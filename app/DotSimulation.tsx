import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  GpuSimulation,
  type GpuConfig,
  type InteractionTool,
  type SimulationPerformance,
} from "./GpuSimulation";
import { Framing } from "./Framing";
import { ControlIcon } from "./ControlIcon";
import { AmbientOrgan } from "./AmbientOrgan";
import { isPointerHeadingToRect } from "./PointerIntent";
import { compileIndexFormula, validateIndexFormula } from "./RelationshipRules";

type Topology = "random" | "ring" | "cliques" | "formula";
type Palette = "chalk" | "ember" | "ice";

type SimulationConfig = {
  count: number;
  dimensions: 2 | 3 | 4;
  contraction: number;
  friendStep: number;
  enemyStep: number;
  rewireChance: number;
  pointSize: number;
  speed: number;
  trail: number;
  topology: Topology;
  friendRule: string;
  enemyRule: string;
  churnRate: number;
  ecology: boolean;
  palette: Palette;
};

type Dance = {
  positions: Float32Array;
  nextPositions: Float32Array;
  friends: Uint32Array;
  enemies: Uint32Array;
  energy: Float32Array;
};

type RepulsiveField = {
  x: number;
  y: number;
  radius: number;
  strength: number;
  expiresAt: number;
};

type ScreenWakeLock = {
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
};

type Preset = {
  // Fixed short-edge scales calibrated from the spread over 2,400 updates.
  zoom: number;
  id: string;
  label: string;
  summary: string;
  config: SimulationConfig;
};

type SharedScenario = {
  activeMode: string;
  config: SimulationConfig;
  ruleDrafts: { friend: string; enemy: string };
  interactionTool: InteractionTool;
  brushRadius: number;
  running: boolean;
  customOpen: boolean;
  ecologyReturnDimensions: SimulationConfig["dimensions"];
  viewRotation: {
    yaw: number;
    pitch: number;
    fourthYaw: number;
    fourthPitch: number;
  };
};

const ORIGINAL_CONFIG: SimulationConfig = {
  count: 1000,
  dimensions: 2,
  contraction: 0.995,
  friendStep: 0.02,
  enemyStep: 0.01,
  rewireChance: 0.1,
  pointSize: 1.15,
  speed: 1,
  trail: 0,
  topology: "random",
  friendRule: "r",
  enemyRule: "r",
  churnRate: 0,
  ecology: false,
  palette: "chalk",
};

const ORIGINAL_PRESET: Preset = {
  id: "original",
  zoom: 0.55,
  label: "Original",
  summary: "Random friends and enemies. The exact 1,000-dot rule.",
  config: ORIGINAL_CONFIG,
};

const PREBUILT_PRESETS: Preset[] = [
  {
    id: "rings",
    zoom: 0.92,
    label: "Rings",
    summary: "Every dot follows the next dot in a chain. Enemies stay random.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 1600,
      friendStep: 0.026,
      enemyStep: 0.006,
      rewireChance: 0,
      pointSize: 1,
      trail: 0.22,
      topology: "ring",
      palette: "ice",
    },
  },
  {
    id: "flies",
    zoom: 0.26,
    label: "Flies",
    summary: "Friend pull and enemy push are equal, making a restless cloud.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 1400,
      contraction: 0.998,
      friendStep: 0.016,
      enemyStep: 0.016,
      rewireChance: 0.36,
      pointSize: 0.95,
      trail: 0.08,
      palette: "chalk",
    },
  },
  {
    id: "cliques",
    zoom: 1.12,
    label: "Cliques",
    summary: "Small friend groups pull together while outsiders push apart.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 1200,
      contraction: 0.99,
      friendStep: 0.018,
      enemyStep: 0.008,
      rewireChance: 0.025,
      pointSize: 1.2,
      trail: 0.16,
      topology: "cliques",
      palette: "ember",
    },
  },
  {
    id: "orbitals",
    zoom: 1.06,
    label: "Orbitals",
    summary: "Six thousand dots trace restrained loops with almost no rewiring.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 6_000,
      contraction: 0.994,
      friendStep: 0.018,
      enemyStep: 0.006,
      rewireChance: 0,
      pointSize: 0.85,
      trail: 0.35,
      topology: "ring",
      palette: "ice",
    },
  },
  {
    id: "fireflies",
    zoom: 0.45,
    label: "Fireflies",
    summary: "Fast rewiring makes a bright, flickering cloud of brief alliances.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 4_500,
      contraction: 0.997,
      friendStep: 0.018,
      enemyStep: 0.017,
      rewireChance: 0.85,
      pointSize: 1.25,
      trail: 0.42,
      palette: "ember",
    },
  },
  {
    id: "archipelago",
    zoom: 1.19,
    label: "Archipelago",
    summary: "Dense cliques collect into islands separated by steady repulsion.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 8_000,
      contraction: 0.98,
      friendStep: 0.018,
      enemyStep: 0.015,
      rewireChance: 0.01,
      pointSize: 0.75,
      trail: 0.08,
      topology: "cliques",
      palette: "ice",
    },
  },
  {
    id: "mirror-dance",
    zoom: 2.04,
    label: "Mirror Dance",
    summary: "Each dot follows its opposite index while its enemy changes at random.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 5_000,
      contraction: 0.982,
      friendStep: 0.018,
      enemyStep: 0.008,
      rewireChance: 0.05,
      pointSize: 0.9,
      trail: 0.22,
      topology: "formula",
      friendRule: "n - i - 1",
      enemyRule: "r",
    },
  },
  {
    id: "sevenfold",
    zoom: 2.33,
    label: "Sevenfold",
    summary: "A modular seven-step relationship rule braids the swarm into repeating paths.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 7_001,
      contraction: 0.97,
      friendStep: 0.018,
      enemyStep: 0.014,
      rewireChance: 0,
      pointSize: 0.78,
      trail: 0.3,
      topology: "formula",
      friendRule: "(i * 7 + 3) % n",
      enemyRule: "(i + n / 2) % n",
      palette: "ice",
    },
  },
  {
    id: "collapse",
    zoom: 0.22,
    label: "Crossfire",
    summary: "Strong competing forces and random rewiring sustain broad turbulence.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 10_000,
      contraction: 0.997,
      friendStep: 0.04,
      enemyStep: 0.038,
      rewireChance: 1,
      pointSize: 0.7,
      trail: 0.05,
    },
  },
  {
    id: "outbreak",
    zoom: 0.28,
    label: "Outbreak",
    summary: "Near-expansion and strong competing forces throw clusters across the field.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 15_000,
      contraction: 0.996,
      friendStep: 0.04,
      enemyStep: 0.036,
      rewireChance: 0.55,
      pointSize: 0.65,
      trail: 0.33,
      palette: "ember",
    },
  },
  {
    id: "filaments",
    zoom: 0.16,
    label: "Filaments",
    summary: "A long-lived ring leaves fine threads as adjacent dots pull past one another.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 12_000,
      contraction: 0.999,
      friendStep: 0.012,
      enemyStep: 0.013,
      rewireChance: 0,
      pointSize: 0.58,
      trail: 0.65,
      topology: "ring",
      palette: "ice",
    },
  },
  {
    id: "tribes",
    zoom: 1.16,
    label: "Tribes",
    summary: "Warm cliques recruit and repel, repeatedly splitting into competing groups.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 9_000,
      contraction: 0.982,
      friendStep: 0.018,
      enemyStep: 0.014,
      rewireChance: 0.08,
      pointSize: 0.82,
      trail: 0.2,
      topology: "cliques",
      palette: "ember",
    },
  },
  {
    id: "static",
    zoom: 0.35,
    label: "Static",
    summary: "A large, fast-rewiring field flickers between balanced attraction and repulsion.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 25_000,
      contraction: 0.999,
      friendStep: 0.01,
      enemyStep: 0.01,
      rewireChance: 1,
      pointSize: 0.55,
      trail: 0.75,
    },
  },
  {
    id: "tidepool",
    zoom: 0.12,
    label: "Tidepool",
    summary: "Slow rewiring and heavy trails make dense forms gather, stretch, and dissolve.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 18_000,
      contraction: 0.997,
      friendStep: 0.035,
      enemyStep: 0.028,
      rewireChance: 0.02,
      pointSize: 0.62,
      trail: 0.5,
      palette: "ice",
    },
  },
  {
    id: "counterpoint",
    zoom: 1.34,
    label: "Counterpoint",
    summary: "Three evenly offset index groups pull and push in a repeating exchange.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 12_000,
      contraction: 0.996,
      friendStep: 0.05,
      enemyStep: 0.05,
      rewireChance: 0,
      pointSize: 0.7,
      trail: 0.28,
      topology: "formula",
      friendRule: "(i + n / 3) % n",
      enemyRule: "(i + 2 * n / 3) % n",
      palette: "ember",
    },
  },
];

const SPECIAL_PRESETS: Preset[] = [
  {
    id: "depth",
    zoom: 0.94,
    label: "3D",
    summary: "Drag to orbit the swarm. Ctrl-drag to push dots away.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 80_000,
      dimensions: 3,
      contraction: 0.997,
      friendStep: 0.014,
      enemyStep: 0.007,
      rewireChance: 0.08,
      pointSize: 0.8,
      trail: 0.12,
      palette: "ice",
    },
  },
  {
    id: "hyper",
    zoom: 0.86,
    label: "4D",
    summary: "Dots dance in xyzw space, continuously projected through 3D.",
    config: {
      ...ORIGINAL_CONFIG,
      count: 120_000,
      dimensions: 4,
      contraction: 0.998,
      friendStep: 0.012,
      enemyStep: 0.007,
      rewireChance: 0.12,
      pointSize: 0.75,
      trail: 0.2,
      palette: "ember",
    },
  },
];

const PRESETS: Preset[] = [ORIGINAL_PRESET, ...PREBUILT_PRESETS, ...SPECIAL_PRESETS];

// A custom link can describe a preset with a different colour, speed or count.
// Match its motion rules once, before the first frame.
function initialZoom(config: SimulationConfig) {
  const match = PRESETS.find(({ config: preset }) =>
    preset.dimensions === config.dimensions && preset.topology === config.topology &&
    preset.contraction === config.contraction && preset.friendStep === config.friendStep &&
    preset.enemyStep === config.enemyStep && preset.rewireChance === config.rewireChance &&
    (config.topology !== "formula" ||
      (preset.friendRule === config.friendRule && preset.enemyRule === config.enemyRule)));
  return match?.zoom ?? (config.dimensions === 3 ? 0.94 : config.dimensions === 4 ? 0.86 : 0.8);
}

function boundedNumber(
  parameters: URLSearchParams,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number,
) {
  const rawValue = parameters.get(key);
  if (rawValue === null || rawValue.trim() === "") return fallback;
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

function validFormula(value: string | null, fallback: string) {
  if (!value || value.length > 160) return fallback;
  try {
    validateIndexFormula(value);
    return value;
  } catch {
    return fallback;
  }
}

function readSharedScenario(search: string): SharedScenario | null {
  const parameters = new URLSearchParams(search);
  const compact = parameters.has("p");
  if (!compact && !parameters.has("mode")) return null;

  const compactMode = parameters.get("p");
  const requestedMode = compact
    ? compactMode === "o"
      ? "original"
      : compactMode === "x"
        ? "custom"
        : compactMode ?? "original"
    : parameters.get("mode") ?? ORIGINAL_PRESET.id;
  const preset = PRESETS.find(({ id }) => id === requestedMode);
  const activeMode = preset?.id ?? (requestedMode === "custom" ? "custom" : ORIGINAL_PRESET.id);
  const baseline = preset?.config ?? ORIGINAL_CONFIG;
  const key = (short: string, legacy: string) => compact ? short : legacy;
  const dimensions = boundedNumber(parameters, key("d", "dimensions"), baseline.dimensions, 2, 4);
  const topologyValue = parameters.get(key("g", "topology"));
  const topology = (["random", "ring", "cliques", "formula"] as const).includes(
    topologyValue as Topology,
  )
    ? topologyValue as Topology
    : baseline.topology;
  const compactPalette = parameters.get(key("pal", "palette"));
  const paletteValue = compact
    ? ({ c: "chalk", e: "ember", i: "ice" } as const)[compactPalette as "c" | "e" | "i"]
    : compactPalette;
  const palette = (["chalk", "ember", "ice"] as const).includes(paletteValue as Palette)
    ? paletteValue as Palette
    : baseline.palette;
  const compactTool = parameters.get(key("u", "tool"));
  const toolValue = compact
    ? ({ h: "hole", a: "add", r: "remove", o: "orbit" } as const)[
        compactTool as "h" | "a" | "r" | "o"
      ]
    : compactTool;
  const requestedTool = (["hole", "add", "remove", "orbit"] as const).includes(
    toolValue as InteractionTool,
  )
    ? toolValue as InteractionTool
    : "hole";
  const interactionTool = requestedTool === "orbit" ? "hole" : requestedTool;
  const friendRule = validFormula(parameters.get(key("fr", "friendRule")), baseline.friendRule);
  const enemyRule = validFormula(parameters.get(key("er", "enemyRule")), baseline.enemyRule);
  const rotationValues = parameters.get("o")?.split(",").map(Number) ?? [];

  return {
    activeMode,
    config: {
      count: Math.round(boundedNumber(parameters, key("n", "dots"), baseline.count, 2, 1_000_000)),
      dimensions: Math.round(dimensions) as SimulationConfig["dimensions"],
      contraction: boundedNumber(parameters, key("c", "center"), baseline.contraction, 0.97, 1.01),
      friendStep: boundedNumber(parameters, key("f", "friend"), baseline.friendStep, 0, 0.08),
      enemyStep: boundedNumber(parameters, key("e", "enemy"), baseline.enemyStep, 0, 0.05),
      rewireChance: boundedNumber(parameters, key("w", "rewire"), baseline.rewireChance, 0, 1),
      pointSize: boundedNumber(parameters, key("s", "size"), baseline.pointSize, 0.5, 3),
      speed: boundedNumber(parameters, key("z", "speed"), baseline.speed, 0.1, 4),
      trail: boundedNumber(parameters, key("t", "trails"), baseline.trail, 0, 0.9),
      topology,
      friendRule,
      enemyRule,
      churnRate: boundedNumber(parameters, key("h", "churn"), baseline.churnRate, 0, 120),
      ecology: parameters.get(key("eco", "ecology")) === "1",
      palette,
    },
    ruleDrafts: {
      friend: parameters.get(key("fd", "friendDraft"))?.slice(0, 160) ?? friendRule,
      enemy: parameters.get(key("ed", "enemyDraft"))?.slice(0, 160) ?? enemyRule,
    },
    interactionTool,
    brushRadius: boundedNumber(parameters, key("b", "brush"), 0.42, 0.08, 1.2),
    running: parameters.get(key("q", "paused")) !== "1",
    customOpen: compact ? parameters.get("ui") === "c" : parameters.get("panel") === "custom",
    ecologyReturnDimensions: Math.round(
      boundedNumber(parameters, key("rd", "returnDimensions"), baseline.dimensions, 2, 4),
    ) as SimulationConfig["dimensions"],
    viewRotation: {
      yaw: Number.isFinite(rotationValues[0]) ? rotationValues[0] : 0,
      pitch: Number.isFinite(rotationValues[1]) ? rotationValues[1] : 0,
      fourthYaw: Number.isFinite(rotationValues[2]) ? rotationValues[2] : 0,
      fourthPitch: Number.isFinite(rotationValues[3]) ? rotationValues[3] : 0,
    },
  };
}

function compactNumber(value: number) {
  return String(Math.round(value * 1_000_000) / 1_000_000);
}

function sharedScenarioSearch(scenario: SharedScenario) {
  const parameters = new URLSearchParams();
  const { config } = scenario;
  const baseline = PRESETS.find((preset) => preset.id === scenario.activeMode)?.config ?? ORIGINAL_CONFIG;
  const setNumber = (name: string, value: number, reference: number) => {
    if (Math.abs(value - reference) > 0.0000005) parameters.set(name, compactNumber(value));
  };
  const setString = (name: string, value: string, reference: string) => {
    if (value !== reference) parameters.set(name, value);
  };

  setNumber("n", config.count, baseline.count);
  setNumber("d", config.dimensions, baseline.dimensions);
  setNumber("c", config.contraction, baseline.contraction);
  setNumber("f", config.friendStep, baseline.friendStep);
  setNumber("e", config.enemyStep, baseline.enemyStep);
  setNumber("w", config.rewireChance, baseline.rewireChance);
  setNumber("h", config.churnRate, baseline.churnRate);
  setNumber("z", config.speed, baseline.speed);
  setNumber("s", config.pointSize, baseline.pointSize);
  setNumber("t", config.trail, baseline.trail);
  setString("g", config.topology, baseline.topology);
  setString("fr", config.friendRule, baseline.friendRule);
  setString("er", config.enemyRule, baseline.enemyRule);
  if (scenario.ruleDrafts.friend !== config.friendRule) parameters.set("fd", scenario.ruleDrafts.friend);
  if (scenario.ruleDrafts.enemy !== config.enemyRule) parameters.set("ed", scenario.ruleDrafts.enemy);
  if (config.ecology !== baseline.ecology) parameters.set("eco", config.ecology ? "1" : "0");
  if (config.ecology && scenario.ecologyReturnDimensions !== baseline.dimensions) {
    parameters.set("rd", String(scenario.ecologyReturnDimensions));
  }
  if (config.palette !== baseline.palette) {
    parameters.set("pal", { chalk: "c", ember: "e", ice: "i" }[config.palette]);
  }
  if (scenario.interactionTool !== "hole") {
    parameters.set(
      "u",
      { hole: "h", add: "a", remove: "r", orbit: "o" }[scenario.interactionTool],
    );
  }
  setNumber("b", scenario.brushRadius, 0.42);
  if (!scenario.running) parameters.set("q", "1");
  if (scenario.customOpen) parameters.set("ui", "c");
  if (
    config.dimensions >= 3 &&
    (
      Math.abs(scenario.viewRotation.yaw) > 0.001 ||
      Math.abs(scenario.viewRotation.pitch) > 0.001 ||
      Math.abs(scenario.viewRotation.fourthYaw ?? 0) > 0.001 ||
      Math.abs(scenario.viewRotation.fourthPitch ?? 0) > 0.001
    )
  ) {
    parameters.set(
      "o",
      [
        scenario.viewRotation.yaw,
        scenario.viewRotation.pitch,
        scenario.viewRotation.fourthYaw ?? 0,
        scenario.viewRotation.fourthPitch ?? 0,
      ].map(compactNumber).join(","),
    );
  }

  if (parameters.size === 0 && scenario.activeMode === "original") return "";
  const mode = scenario.activeMode === "original"
    ? "o"
    : scenario.activeMode === "custom"
      ? "x"
      : scenario.activeMode;
  const ordered = new URLSearchParams([["p", mode]]);
  parameters.forEach((value, name) => ordered.set(name, value));
  return `?${ordered.toString()}`;
}

const COLORS: Record<Palette, { background: string; dot: string }> = {
  chalk: { background: "10, 10, 10", dot: "#f2efe7" },
  ember: { background: "11, 8, 7", dot: "#ff7650" },
  ice: { background: "7, 10, 12", dot: "#9ee8ff" },
};

const GPU_COLORS: Record<
  Palette,
  { background: [number, number, number]; dot: [number, number, number] }
> = {
  chalk: {
    background: [10 / 255, 10 / 255, 10 / 255],
    dot: [242 / 255, 239 / 255, 231 / 255],
  },
  ember: {
    background: [11 / 255, 8 / 255, 7 / 255],
    dot: [1, 118 / 255, 80 / 255],
  },
  ice: {
    background: [7 / 255, 10 / 255, 12 / 255],
    dot: [158 / 255, 232 / 255, 1],
  },
};

function toGpuConfig(config: SimulationConfig): GpuConfig {
  const colors = GPU_COLORS[config.palette];
  return {
    ...config,
    color: colors.dot,
    background: colors.background,
  };
}

function createDance(config: SimulationConfig): Dance {
  const positions = new Float32Array(config.count * 2);
  const nextPositions = new Float32Array(config.count * 2);
  const friends = new Uint32Array(config.count);
  const enemies = new Uint32Array(config.count);
  const energy = new Float32Array(config.count);
  const cliqueSize = 12;
  const friendFormula =
    config.topology === "formula" ? compileIndexFormula(config.friendRule) : null;
  const enemyFormula =
    config.topology === "formula" ? compileIndexFormula(config.enemyRule) : null;

  for (let index = 0; index < config.count; index += 1) {
    const offset = index * 2;
    if (config.topology === "ring") {
      const angle = (index / config.count) * Math.PI * 2;
      positions[offset] = Math.cos(angle);
      positions[offset + 1] = Math.sin(angle);
      friends[index] = (index + 1) % config.count;
    } else {
      positions[offset] = Math.random() * 2 - 1;
      positions[offset + 1] = Math.random() * 2 - 1;

      if (config.topology === "cliques") {
        const cliqueStart = Math.floor(index / cliqueSize) * cliqueSize;
        const cliqueEnd = Math.min(cliqueStart + cliqueSize, config.count);
        friends[index] =
          cliqueStart + Math.floor(Math.random() * (cliqueEnd - cliqueStart));
      } else {
        friends[index] = Math.floor(Math.random() * config.count);
      }
    }
    if (friendFormula) {
      friends[index] = friendFormula(
        index,
        config.count,
        Math.floor(Math.random() * config.count),
      );
    }
    enemies[index] = enemyFormula
      ? enemyFormula(index, config.count, Math.floor(Math.random() * config.count))
      : Math.floor(Math.random() * config.count);
    energy[index] = 1;
  }

  return { positions, nextPositions, friends, enemies, energy };
}

function resizeDance(dance: Dance, config: SimulationConfig) {
  const resized = createDance(config);
  const copiedCoordinates = Math.min(dance.positions.length, resized.positions.length);
  const copiedDots = Math.min(dance.energy.length, resized.energy.length);
  resized.positions.set(dance.positions.subarray(0, copiedCoordinates));
  resized.nextPositions.set(dance.nextPositions.subarray(0, copiedCoordinates));
  resized.energy.set(dance.energy.subarray(0, copiedDots));
  if (config.topology !== "ring" && config.topology !== "formula") {
    for (let index = 0; index < copiedDots; index += 1) {
      if (dance.friends[index] < config.count) resized.friends[index] = dance.friends[index];
      if (dance.enemies[index] < config.count) resized.enemies[index] = dance.enemies[index];
    }
  }
  return resized;
}

function updateDanceRelationships(dance: Dance, config: SimulationConfig) {
  const relationships = createDance(config);
  dance.friends.set(relationships.friends);
  dance.enemies.set(relationships.enemies);
}

function formatValue(key: keyof SimulationConfig, value: number) {
  if (key === "count") return value.toLocaleString("en-US");
  if (key === "contraction") return value.toFixed(4);
  if (key === "rewireChance") return `${(value * 100).toFixed(1)}%`;
  if (key === "churnRate") return `${value.toFixed(1)}/s`;
  if (key === "trail") return `${(value * 100).toFixed(1)}%`;
  if (key === "speed") return `${value.toFixed(2)}×`;
  return value.toFixed(key === "pointSize" ? 2 : 4);
}

function getMusicIntensity(config: SimulationConfig, running: boolean) {
  const force = Math.min(0.34, (config.friendStep + config.enemyStep) * 6);
  const rewiring = Math.min(0.16, config.rewireChance * 0.2);
  const speed = Math.min(0.14, config.speed * 0.045);
  const dimensionality = (config.dimensions - 2) * 0.08;
  const ecology = config.ecology ? 0.14 : 0;
  const churn = Math.min(0.08, config.churnRate / 1500);
  const intensity = 0.16 + force + rewiring + speed + dimensionality + ecology + churn;
  return Math.min(0.95, Math.max(0.12, running ? intensity : intensity * 0.35));
}

export function DotSimulation() {
  const [hideControls, setHideControls] = useState(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("hud") === "0",
  );
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const prebuiltMenuRef = useRef<HTMLDivElement>(null);
  const prebuiltDropdownRef = useRef<HTMLDivElement>(null);
  const prebuiltButtonRef = useRef<HTMLButtonElement>(null);
  const prebuiltCloseTimerRef = useRef<number | null>(null);
  const prebuiltIntentCleanupRef = useRef<(() => void) | null>(null);
  const aboutButtonRef = useRef<HTMLButtonElement>(null);
  const aboutPanelRef = useRef<HTMLElement>(null);
  const performanceButtonRef = useRef<HTMLButtonElement>(null);
  const performanceHudRef = useRef<HTMLDivElement>(null);
  const gpuRef = useRef<GpuSimulation | null>(null);
  const configRef = useRef<SimulationConfig>({ ...ORIGINAL_CONFIG });
  const danceRef = useRef<Dance>(createDance(ORIGINAL_CONFIG));
  const repulsiveFieldsRef = useRef<RepulsiveField[]>([]);
  const ecologyPreviousDimensionsRef = useRef<SimulationConfig["dimensions"]>(2);
  const musicRef = useRef<AmbientOrgan | null>(null);
  const wakeLockRef = useRef<ScreenWakeLock | null>(null);
  const urlUpdateTimerRef = useRef<number | null>(null);
  const performanceUpdateRef = useRef(0);
  const orbitGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    fourthDimension: boolean;
  } | null>(null);
  const viewRotationRef = useRef({
    yaw: 0,
    pitch: 0,
    fourthYaw: 0,
    fourthPitch: 0,
  });
  const runningRef = useRef(true);
  const [running, setRunning] = useState(true);
  const [activeMode, setActiveMode] = useState("original");
  const [prebuiltsOpen, setPrebuiltsOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [config, setConfig] = useState<SimulationConfig>({ ...ORIGINAL_CONFIG });
  const [generation, setGeneration] = useState(1);
  const [engineLabel, setEngineLabel] = useState("Detecting GPU");
  const [maximumCount, setMaximumCount] = useState(1_000_000);
  const [ruleDrafts, setRuleDrafts] = useState({
    friend: ORIGINAL_CONFIG.friendRule,
    enemy: ORIGINAL_CONFIG.enemyRule,
  });
  const [ruleError, setRuleError] = useState("");
  const [interactionTool, setInteractionTool] = useState<InteractionTool>("hole");
  const [brushRadius, setBrushRadius] = useState(0.42);
  const [interactionStatus, setInteractionStatus] = useState("");
  const framing = useRef(new Framing(ORIGINAL_PRESET.zoom));
  const keyboardNavigation = useRef(false);
  const painting = useRef<{ pointerId: number; tool: InteractionTool } | null>(null);
  const [fullscreenActive, setFullscreenActive] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [spinning, setSpinning] = useState(false);
  const [track, setTrack] = useState<"auto" | "organ" | "prism">("auto");
  const activeTrack = track === "auto" ? (config.dimensions === 4 ? "prism" : "organ") : track;
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [musicVolume, setMusicVolume] = useState(0.38);
  const [transportStatus, setTransportStatus] = useState("");
  const [urlReady, setUrlReady] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [performanceOpen, setPerformanceOpen] = useState(false);
  const [performanceMetrics, setPerformanceMetrics] = useState<SimulationPerformance | null>(null);
  const [orbiting, setOrbiting] = useState(false);
  const [viewRotation, setViewRotation] = useState({
    yaw: 0,
    pitch: 0,
    fourthYaw: 0,
    fourthPitch: 0,
  });

  const cancelPrebuiltClose = useCallback(() => {
    if (prebuiltCloseTimerRef.current !== null) {
      window.clearTimeout(prebuiltCloseTimerRef.current);
      prebuiltCloseTimerRef.current = null;
    }
    prebuiltIntentCleanupRef.current?.();
    prebuiltIntentCleanupRef.current = null;
  }, []);

  const closePrebuilts = useCallback(() => {
    cancelPrebuiltClose();
    setPrebuiltsOpen(false);
  }, [cancelPrebuiltClose]);

  const preservePrebuiltsForPointerIntent = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "mouse") return;
      const target = prebuiltDropdownRef.current?.getBoundingClientRect();
      if (!target || event.clientY >= target.top) {
        closePrebuilts();
        return;
      }

      cancelPrebuiltClose();
      const origin = { x: event.clientX, y: event.clientY };
      const onPointerMove = (moveEvent: PointerEvent) => {
        if (prebuiltMenuRef.current?.contains(moveEvent.target as Node)) {
          cancelPrebuiltClose();
          return;
        }
        if (
          !isPointerHeadingToRect(
            origin,
            { x: moveEvent.clientX, y: moveEvent.clientY },
            target,
          )
        ) {
          closePrebuilts();
        }
      };

      window.addEventListener("pointermove", onPointerMove);
      prebuiltIntentCleanupRef.current = () => {
        window.removeEventListener("pointermove", onPointerMove);
      };
      prebuiltCloseTimerRef.current = window.setTimeout(closePrebuilts, 420);
    },
    [cancelPrebuiltClose, closePrebuilts],
  );

  const reset = useCallback((nextConfig?: SimulationConfig) => {
    const resolvedConfig = nextConfig ?? configRef.current;
    repulsiveFieldsRef.current = [];
    if (gpuRef.current) {
      gpuRef.current.reset(toGpuConfig(resolvedConfig));
    } else {
      danceRef.current = createDance(resolvedConfig);
    }
    musicRef.current?.accent();
    setGeneration((value) => value + 1);
  }, []);

  const applyConfig = useCallback(
    (nextConfig: SimulationConfig, rebuild = true) => {
      configRef.current = nextConfig;
      setConfig(nextConfig);
      if (rebuild) reset(nextConfig);
    },
    [reset],
  );

  const updateViewRotation = useCallback((
    yaw: number,
    pitch: number,
    fourthYaw = viewRotationRef.current.fourthYaw ?? 0,
    fourthPitch = viewRotationRef.current.fourthPitch ?? 0,
  ) => {
    setSpinning(false);
    const next = {
      yaw,
      pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch)),
      fourthYaw,
      fourthPitch,
    };
    viewRotationRef.current = next;
    setViewRotation(next);
    gpuRef.current?.setViewRotation(
      next.yaw,
      next.pitch,
      next.fourthYaw,
      next.fourthPitch,
    );
  }, []);

  const selectMode = useCallback(
    (mode: string) => {
      closePrebuilts();
      setCustomOpen(false);
      setAboutOpen(false);
      setActiveMode(mode);
      setInteractionTool("hole");
      setInteractionStatus("");
      const preset = PRESETS.find((item) => item.id === mode);
      if (preset) {
        setRuleDrafts({
          friend: preset.config.friendRule,
          enemy: preset.config.enemyRule,
        });
        framing.current = new Framing(preset.zoom);
        applyConfig({ ...preset.config });
      }
    },
    [applyConfig, closePrebuilts],
  );

  const selectRandomPrebuilt = useCallback(() => {
    const candidates = PREBUILT_PRESETS.filter((preset) => preset.id !== activeMode);
    const preset = candidates[Math.floor(Math.random() * candidates.length)];
    selectMode(preset.id);
    setPrebuiltsOpen(true);
  }, [activeMode, selectMode]);

  const toggleCustom = useCallback(() => {
    closePrebuilts();
    setAboutOpen(false);
    setPerformanceOpen(false);
    setCustomOpen((value) => !value);
  }, [closePrebuilts]);

  const closeAbout = useCallback(() => {
    setAboutOpen(false);
    requestAnimationFrame(() => aboutButtonRef.current?.focus());
  }, []);

  const toggleAbout = useCallback(() => {
    closePrebuilts();
    setCustomOpen(false);
    setPerformanceOpen(false);
    setAboutOpen((value) => !value);
  }, [closePrebuilts]);

  const updateCustom = useCallback(
    <Key extends keyof SimulationConfig>(key: Key, value: SimulationConfig[Key]) => {
      setActiveMode("custom");
      const previousConfig = configRef.current;
      let nextConfig = { ...previousConfig, [key]: value };
      const gpu = gpuRef.current;
      if (key === "count") {
        if (gpu) {
          nextConfig = {
            ...nextConfig,
            count: gpu.setPopulation(Number(value), toGpuConfig(nextConfig)),
          };
        } else {
          danceRef.current = resizeDance(danceRef.current, nextConfig);
        }
      } else if (key === "dimensions") {
        gpu?.setDimensions(previousConfig.dimensions, nextConfig.dimensions);
        if (Number(value) < 3 && interactionTool === "orbit") setInteractionTool("hole");
      } else if (
        key === "topology" ||
        key === "friendRule" ||
        key === "enemyRule"
      ) {
        if (gpu) gpu.setRelationships(toGpuConfig(nextConfig));
        else updateDanceRelationships(danceRef.current, nextConfig);
      }
      configRef.current = nextConfig;
      setConfig(nextConfig);
    },
    [interactionTool],
  );

  const setEcologyEnabled = useCallback((enabled: boolean) => {
    setActiveMode("custom");
    if (enabled) {
      ecologyPreviousDimensionsRef.current = configRef.current.dimensions;
      setInteractionTool((tool) => tool === "orbit" ? "hole" : tool);
    }
    const nextConfig = {
      ...configRef.current,
      ecology: enabled,
      dimensions: enabled ? 2 as const : ecologyPreviousDimensionsRef.current,
    };
    configRef.current = nextConfig;
    setConfig(nextConfig);
    if (gpuRef.current) {
      gpuRef.current.setEcology(enabled, toGpuConfig(nextConfig));
      if (!enabled && nextConfig.dimensions > 2) {
        gpuRef.current.setDimensions(2, nextConfig.dimensions);
      }
    } else {
      danceRef.current.energy.fill(1);
    }
    setInteractionStatus(
      enabled
        ? "Ecology joined the current dance. Atomic dots are conserved."
        : "Colonies burst back into unit dots.",
    );
  }, []);

  const applyRelationshipRules = useCallback(() => {
    try {
      validateIndexFormula(ruleDrafts.friend);
      validateIndexFormula(ruleDrafts.enemy);
      setRuleError("");
      const nextConfig: SimulationConfig = {
        ...configRef.current,
        topology: "formula",
        friendRule: ruleDrafts.friend,
        enemyRule: ruleDrafts.enemy,
      };
      configRef.current = nextConfig;
      setConfig(nextConfig);
      if (gpuRef.current) gpuRef.current.setRelationships(toGpuConfig(nextConfig));
      else updateDanceRelationships(danceRef.current, nextConfig);
    } catch (error) {
      setRuleError(error instanceof Error ? error.message : "The relationship formula is invalid.");
    }
  }, [ruleDrafts]);

  const applyInteraction = useCallback(
    (modelX: number, modelY: number, tool = interactionTool) => {
      const activeConfig = configRef.current;
      if (tool === "orbit") {
        setInteractionStatus("Orbit is active. Drag the canvas to rotate the view.");
        return;
      }
      if (gpuRef.current) {
        const nextCount = gpuRef.current.interact(
          tool,
          modelX,
          modelY,
          brushRadius,
          toGpuConfig(activeConfig),
        );
        if (nextCount !== activeConfig.count) {
          const nextConfig = { ...activeConfig, count: nextCount };
          configRef.current = nextConfig;
          setConfig(nextConfig);
          setInteractionStatus(`Added ${nextCount - activeConfig.count} dots.`);
        } else {
          setInteractionStatus(
            tool === "hole"
              ? "Half-second repulsive pulse applied."
              : tool === "remove"
                ? activeConfig.ecology
                  ? "Killed colonies burst into conserved atomic dots."
                  : "Removed dots inside the brush."
                : "Population capacity reached.",
          );
        }
        return;
      }

      const dance = danceRef.current;
      if (tool === "add") {
        const added = Math.min(32, maximumCount - activeConfig.count);
        if (added <= 0) return;
        const nextConfig = { ...activeConfig, count: activeConfig.count + added };
        const nextDance = createDance(nextConfig);
        nextDance.positions.set(dance.positions);
        nextDance.nextPositions.set(dance.nextPositions);
        nextDance.friends.set(dance.friends);
        nextDance.enemies.set(dance.enemies);
        nextDance.energy.set(dance.energy);
        for (let index = activeConfig.count; index < nextConfig.count; index += 1) {
          const angle = Math.random() * Math.PI * 2;
          const distance = Math.random() * brushRadius * 0.45;
          nextDance.positions[index * 2] = modelX + Math.cos(angle) * distance;
          nextDance.positions[index * 2 + 1] = modelY + Math.sin(angle) * distance;
        }
        danceRef.current = nextDance;
        configRef.current = nextConfig;
        setConfig(nextConfig);
        setInteractionStatus(`Added ${added} dots.`);
        return;
      }

      if (tool === "hole") {
        repulsiveFieldsRef.current = [
          ...repulsiveFieldsRef.current,
          {
            x: modelX,
            y: modelY,
            radius: brushRadius,
            strength: Math.min(0.075, 0.025 + brushRadius * 0.07),
            expiresAt: performance.now() + 500,
          },
        ].slice(-8);
        setInteractionStatus("Half-second repulsive pulse applied.");
        return;
      }

      for (let index = 0; index < activeConfig.count; index += 1) {
        const offset = index * 2;
        const deltaX = dance.positions[offset] - modelX;
        const deltaY = dance.positions[offset + 1] - modelY;
        const distance = Math.hypot(deltaX, deltaY);
        if (distance >= brushRadius) continue;
        dance.positions[offset] = 40;
        dance.positions[offset + 1] = 40;
        dance.energy[index] = 0;
      }
      setInteractionStatus("Removed dots inside the brush.");
    },
    [brushRadius, interactionTool, maximumCount],
  );

  const selectInteractionTool = useCallback((tool: InteractionTool) => {
    setInteractionTool(tool);
    setInteractionStatus(
      tool === "hole" ? "Ctrl-drag the swarm to repel dots." : tool === "orbit"
        ? "Orbit active. Shift-drag rotates through W in 4D."
        : `${tool === "add" ? "Add dots" : "Remove dots"} active.`,
    );
    if (window.matchMedia("(max-width: 900px)").matches) {
      setCustomOpen(false);
      requestAnimationFrame(() => canvasRef.current?.focus());
    }
  }, []);

  const interactFromPointer = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>, tool = interactionTool) => {
      const bounds = event.currentTarget.getBoundingClientRect();
      const scale = framing.current.scale * Math.min(bounds.width, bounds.height) / 2;
      const modelX = (event.clientX - bounds.left - bounds.width / 2) / scale;
      const screenY = (event.clientY - bounds.top - bounds.height / 2) / scale;
      applyInteraction(modelX, gpuRef.current ? -screenY : screenY, tool);
    },
    [applyInteraction, interactionTool],
  );

  useEffect(() => {
    if (!spinning) return;
    if (config.dimensions < 3) {
      setSpinning(false);
      return;
    }
    let last = performance.now();
    let frame: number;
    const turn = (now: number) => {
      const view = viewRotationRef.current;
      const yaw = (view.yaw + Math.min(100, now - last) * 0.00024) % (2 * Math.PI);
      last = now;
      viewRotationRef.current = { ...view, yaw };
      gpuRef.current?.setViewRotation(yaw, view.pitch, view.fourthYaw, view.fourthPitch);
      frame = requestAnimationFrame(turn);
    };
    frame = requestAnimationFrame(turn);
    return () => {
      cancelAnimationFrame(frame);
      setViewRotation(viewRotationRef.current);
    };
  }, [spinning, config.dimensions]);

  const resetView = useCallback(() => {
    framing.current.reset();
    updateViewRotation(0, 0, 0, 0);
    setInteractionStatus("View reset.");
  }, [updateViewRotation]);

  const beginCanvasGesture = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      if (hideControls || !hudVisible) {
        setHideControls(false);
        setHudVisible(true);
        return;
      }
      const repel = event.ctrlKey && event.button === 0;
      const brush = interactionTool === "add" || interactionTool === "remove";
      const shouldOrbit = configRef.current.dimensions >= 3 && (!brush || event.button === 2 || event.altKey);
      if (!repel && shouldOrbit) {
        setSpinning(false);
        orbitGestureRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          lastY: event.clientY,
          moved: false,
          fourthDimension: configRef.current.dimensions === 4 && event.shiftKey,
        };
        return;
      }
      if (repel || (brush && event.button === 0)) {
        const tool = repel ? "hole" : interactionTool;
        painting.current = { pointerId: event.pointerId, tool };
        interactFromPointer(event, tool);
      }
    },
    [hideControls, hudVisible, interactionTool, interactFromPointer],
  );

  const moveCanvasGesture = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const gesture = orbitGestureRef.current;
      if (gesture?.pointerId === event.pointerId) {
        event.preventDefault();
        const totalDistance = Math.hypot(
          event.clientX - gesture.startX,
          event.clientY - gesture.startY,
        );
        if (totalDistance > 4) {
          gesture.moved = true;
          setOrbiting(true);
        }
        if (gesture.moved) {
          const deltaX = event.clientX - gesture.lastX;
          const deltaY = event.clientY - gesture.lastY;
          const rotation = viewRotationRef.current;
          if (gesture.fourthDimension) {
            updateViewRotation(
              rotation.yaw,
              rotation.pitch,
              rotation.fourthYaw + deltaX * 0.006,
              rotation.fourthPitch - deltaY * 0.006,
            );
          } else {
            updateViewRotation(
              rotation.yaw + deltaX * 0.006,
              rotation.pitch - deltaY * 0.006,
            );
          }
        }
        gesture.lastX = event.clientX;
        gesture.lastY = event.clientY;
        return;
      }
      if (painting.current?.pointerId === event.pointerId && (event.buttons & 1)) {
        interactFromPointer(event, painting.current.tool);
      }
    },
    [interactFromPointer, updateViewRotation],
  );

  const finishCanvasOrbit = useCallback((pointerId: number) => {
    if (painting.current?.pointerId === pointerId) painting.current = null;
    if (orbitGestureRef.current?.pointerId !== pointerId) return;
    orbitGestureRef.current = null;
    setOrbiting(false);
  }, []);

  const endCanvasGesture = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      finishCanvasOrbit(event.pointerId);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    },
    [finishCanvasOrbit],
  );

  const toggleRunning = useCallback(() => {
    setRunning((value) => {
      runningRef.current = !value;
      return !value;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const sharedScenario = readSharedScenario(window.location.search);
      if (sharedScenario) {
        framing.current = new Framing(initialZoom(sharedScenario.config));
        configRef.current = sharedScenario.config;
        ecologyPreviousDimensionsRef.current = sharedScenario.ecologyReturnDimensions;
        runningRef.current = sharedScenario.running;
        if (gpuRef.current) {
          gpuRef.current.reset(toGpuConfig(sharedScenario.config));
        } else {
          danceRef.current = createDance(sharedScenario.config);
        }
        setConfig(sharedScenario.config);
        setActiveMode(sharedScenario.activeMode);
        setRuleDrafts(sharedScenario.ruleDrafts);
        setInteractionTool(sharedScenario.interactionTool);
        setBrushRadius(sharedScenario.brushRadius);
        setRunning(sharedScenario.running);
        setCustomOpen(sharedScenario.customOpen);
        viewRotationRef.current = sharedScenario.viewRotation;
        setViewRotation(sharedScenario.viewRotation);
        gpuRef.current?.setViewRotation(
          sharedScenario.viewRotation.yaw,
          sharedScenario.viewRotation.pitch,
          sharedScenario.viewRotation.fourthYaw,
          sharedScenario.viewRotation.fourthPitch,
        );
      }
      setUrlReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    if (urlUpdateTimerRef.current !== null) {
      window.clearTimeout(urlUpdateTimerRef.current);
    }
    urlUpdateTimerRef.current = window.setTimeout(() => {
      const scenario = sharedScenarioSearch({
        activeMode,
        config,
        ruleDrafts,
        interactionTool,
        brushRadius,
        running,
        customOpen,
        ecologyReturnDimensions: ecologyPreviousDimensionsRef.current,
        viewRotation,
      });
      const search = hideControls ? `${scenario || "?p=o"}&hud=0` : scenario;
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${search}${window.location.hash}`,
      );
      urlUpdateTimerRef.current = null;
    }, 180);
    return () => {
      if (urlUpdateTimerRef.current !== null) {
        window.clearTimeout(urlUpdateTimerRef.current);
        urlUpdateTimerRef.current = null;
      }
    };
  }, [
    activeMode,
    brushRadius,
    config,
    customOpen,
    hideControls,
    interactionTool,
    ruleDrafts,
    running,
    urlReady,
    viewRotation,
  ]);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    const animationFrame = requestAnimationFrame(() => {
      if (prefersReducedMotion.matches) {
        runningRef.current = false;
        setRunning(false);
      }
    });
    return () => cancelAnimationFrame(animationFrame);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gpu = GpuSimulation.create(canvas, toGpuConfig(configRef.current));
    if (gpu) {
      gpuRef.current = gpu;
      gpu.setViewRotation(
        viewRotationRef.current.yaw,
        viewRotationRef.current.pitch,
        viewRotationRef.current.fourthYaw,
        viewRotationRef.current.fourthPitch,
      );
      setEngineLabel("WebGL2 GPU");
      setMaximumCount(gpu.maximumCount);

      let animationFrame = 0;
      const resize = () => {
        const bounds = canvas.getBoundingClientRect();
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        gpu.resize(
          bounds.width,
          bounds.height,
          pixelRatio,
          toGpuConfig(configRef.current).background,
        );
      };
      const draw = () => {
        const activeConfig = configRef.current;
        gpu.frame(toGpuConfig(activeConfig), runningRef.current, framing.current);
        if (activeConfig.ecology) {
          const stats = gpu.getEcologyStats();
          canvas.dataset.atomicUnits = String(stats.atomicUnits);
          canvas.dataset.activeColonies = String(stats.activeColonies);
          canvas.dataset.ecologyCenterX = stats.centerX.toFixed(6);
          canvas.dataset.ecologyCenterY = stats.centerY.toFixed(6);
        } else {
          delete canvas.dataset.atomicUnits;
          delete canvas.dataset.activeColonies;
          delete canvas.dataset.ecologyCenterX;
          delete canvas.dataset.ecologyCenterY;
        }
        const now = performance.now();
        if (now - performanceUpdateRef.current >= 500) {
          performanceUpdateRef.current = now;
          setPerformanceMetrics(gpu.getPerformanceMetrics());
        }
        animationFrame = requestAnimationFrame(draw);
      };

      resize();
      window.addEventListener("resize", resize);
      animationFrame = requestAnimationFrame(draw);
      return () => {
        window.removeEventListener("resize", resize);
        cancelAnimationFrame(animationFrame);
        gpuRef.current = null;
        gpu.destroy();
      };
    }

    setEngineLabel("CPU fallback");
    setMaximumCount(20_000);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return;

    let animationFrame = 0;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let churnCarry = 0;
    let iterationCarry = 0;
    let previousFrameTime = performance.now();
    let performanceElapsed = 0;
    let performanceFrames = 0;
    let performanceIterations = 0;

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      const color = COLORS[configRef.current.palette];
      context.fillStyle = `rgb(${color.background})`;
      context.fillRect(0, 0, width, height);
    };

    const step = (repulsiveStepScale: number, simulationStep: boolean) => {
      const dance = danceRef.current;
      const activeConfig = configRef.current;
      const { positions, nextPositions, friends, enemies, energy } = dance;

      for (let index = 0; index < activeConfig.count; index += 1) {
        const offset = index * 2;
        const friendOffset = friends[index] * 2;
        const enemyOffset = enemies[index] * 2;
        const x = positions[offset];
        const y = positions[offset + 1];
        if (Math.abs(x) > 20 || Math.abs(y) > 20) {
          nextPositions[offset] = x;
          nextPositions[offset + 1] = y;
          continue;
        }
        const friendX = positions[friendOffset] - x;
        const friendY = positions[friendOffset + 1] - y;
        const friendDistance = 0.01 + Math.hypot(friendX, friendY);
        const enemyX = positions[enemyOffset] - x;
        const enemyY = positions[enemyOffset + 1] - y;
        const enemyDistance = 0.01 + Math.hypot(enemyX, enemyY);

        let nextX = x;
        let nextY = y;
        if (simulationStep) {
          nextX =
            activeConfig.contraction * x +
            (activeConfig.friendStep * friendX) / friendDistance -
            (activeConfig.enemyStep * enemyX) / enemyDistance;
          nextY =
            activeConfig.contraction * y +
            (activeConfig.friendStep * friendY) / friendDistance -
            (activeConfig.enemyStep * enemyY) / enemyDistance;
        }

        for (const field of repulsiveFieldsRef.current) {
          let fieldX = x - field.x;
          let fieldY = y - field.y;
          let fieldDistance = Math.hypot(fieldX, fieldY);
          if (fieldDistance >= field.radius) continue;
          if (fieldDistance < 0.0001) {
            const angle = index * 2.399963229728653;
            fieldX = Math.cos(angle);
            fieldY = Math.sin(angle);
            fieldDistance = 1;
          }
          const normalizedDistance = fieldDistance / field.radius;
          const smoothDistance = normalizedDistance * normalizedDistance * (3 - 2 * normalizedDistance);
          const force = field.strength * (1 - smoothDistance) ** 2 * repulsiveStepScale;
          nextX += (fieldX / fieldDistance) * force;
          nextY += (fieldY / fieldDistance) * force;
        }

        if (activeConfig.ecology && simulationStep) {
          const feeding = 1 - Math.min(1, Math.max(0, (friendDistance - 0.025) / 0.135));
          const pressure = 1 - Math.min(1, Math.max(0, (enemyDistance - 0.02) / 0.1));
          let nextEnergy = energy[index] + feeding * 0.012 - pressure * 0.008 - 0.0012;
          if (nextEnergy > 3.2) {
            const angle = Math.random() * Math.PI * 2;
            nextX += Math.cos(angle) * (0.35 + Math.random() * 0.25);
            nextY += Math.sin(angle) * (0.35 + Math.random() * 0.25);
            nextEnergy = 1;
          }
          if (nextEnergy <= 0) {
            nextX = Math.random() * 2 - 1;
            nextY = Math.random() * 2 - 1;
            nextEnergy = 1;
          }
          energy[index] = nextEnergy;
        }

        nextPositions[offset] = nextX;
        nextPositions[offset + 1] = nextY;
      }

      dance.positions = nextPositions;
      dance.nextPositions = positions;

      if (simulationStep && Math.random() < activeConfig.rewireChance) {
        const batchSize = Math.min(
          256,
          Math.max(1, Math.ceil(activeConfig.count / 128)),
        );
        for (let update = 0; update < batchSize; update += 1) {
          const dancer = Math.floor(Math.random() * activeConfig.count);
          friends[dancer] = Math.floor(Math.random() * activeConfig.count);
          enemies[dancer] = Math.floor(Math.random() * activeConfig.count);
        }
      }
    };

    const churnOne = (activeConfig: SimulationConfig) => {
      const dance = danceRef.current;
      const dancer = Math.floor(Math.random() * activeConfig.count);
      dance.positions[dancer * 2] = Math.random() * 2 - 1;
      dance.positions[dancer * 2 + 1] = Math.random() * 2 - 1;
      dance.energy[dancer] = activeConfig.ecology ? 0.55 + Math.random() * 0.45 : 1;
      dance.friends[dancer] = Math.floor(Math.random() * activeConfig.count);
      dance.enemies[dancer] = Math.floor(Math.random() * activeConfig.count);
    };

    const draw = (frameTime: number) => {
      const activeConfig = configRef.current;
      const rawElapsedMilliseconds = Math.max(0.01, frameTime - previousFrameTime);
      const elapsedSeconds = Math.min(0.1, rawElapsedMilliseconds / 1000);
      previousFrameTime = frameTime;
      repulsiveFieldsRef.current = repulsiveFieldsRef.current.filter(
        (field) => field.expiresAt > frameTime,
      );
      let performedIterations = 0;
      if (runningRef.current) {
        iterationCarry += activeConfig.speed;
        performedIterations = Math.floor(iterationCarry);
        iterationCarry -= performedIterations;
        churnCarry += activeConfig.churnRate * elapsedSeconds;
        const churnEvents = Math.min(120, Math.floor(churnCarry));
        churnCarry -= churnEvents;
        for (let event = 0; event < churnEvents; event += 1) churnOne(activeConfig);
      }
      const updateIterations = Math.max(
        performedIterations,
        repulsiveFieldsRef.current.length > 0 ? 1 : 0,
      );
      const repulsiveStepScale = repulsiveFieldsRef.current.length > 0
        ? Math.min(4, elapsedSeconds * 60) / updateIterations
        : 0;
      for (let iteration = 0; iteration < updateIterations; iteration += 1) {
        step(repulsiveStepScale, iteration < performedIterations);
      }

      performanceElapsed += rawElapsedMilliseconds;
      performanceFrames += 1;
      performanceIterations += performedIterations;
      if (performanceElapsed >= 500) {
        const seconds = performanceElapsed / 1000;
        setPerformanceMetrics({
          fps: performanceFrames / seconds,
          frameMilliseconds: performanceElapsed / performanceFrames,
          updatesPerSecond: performanceIterations / seconds,
          dots: activeConfig.count,
          dimensions: 2,
          renderWidth: canvas.width,
          renderHeight: canvas.height,
          pixelRatio,
          textureSize: 0,
          estimatedBufferMegabytes:
            (danceRef.current.positions.byteLength +
              danceRef.current.nextPositions.byteLength +
              danceRef.current.friends.byteLength +
              danceRef.current.enemies.byteLength +
              danceRef.current.energy.byteLength) /
            (1024 * 1024),
          renderer: "Canvas 2D CPU fallback",
          cameraYaw: 0,
          cameraPitch: 0,
        });
        performanceElapsed = 0;
        performanceFrames = 0;
        performanceIterations = 0;
      }

      const color = COLORS[activeConfig.palette];
      context.fillStyle = `rgba(${color.background}, ${1 - activeConfig.trail})`;
      context.fillRect(0, 0, width, height);
      context.fillStyle = color.dot;

      const positions = danceRef.current.positions;
      const scale = Math.min(width, height) * framing.current.advance(elapsedSeconds) / 2;
      const centerX = width / 2;
      const centerY = height / 2;

      context.beginPath();
      for (let index = 0; index < activeConfig.count; index += 1) {
        if (Math.abs(positions[index * 2]) > 20) continue;
        const x = centerX + positions[index * 2] * scale;
        const y = centerY + positions[index * 2 + 1] * scale;
        const pointSize =
          activeConfig.pointSize *
          (activeConfig.ecology ? Math.min(3.2, Math.max(0.15, danceRef.current.energy[index])) : 1);
        context.moveTo(x + pointSize, y);
        context.arc(x, y, pointSize, 0, Math.PI * 2);
      }
      context.fill();
      animationFrame = requestAnimationFrame(draw);
    };

    resize();
    window.addEventListener("resize", resize);
    animationFrame = requestAnimationFrame(draw);

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animationFrame);
    };
  }, []);

  useEffect(() => {
    if (!aboutOpen) return;
    requestAnimationFrame(() => {
      aboutPanelRef.current?.querySelector<HTMLButtonElement>(".panel-close")?.focus();
    });
    const dismissAbout = (event: PointerEvent) => {
      if (
        !aboutPanelRef.current?.contains(event.target as Node) &&
        !aboutButtonRef.current?.contains(event.target as Node)
      ) {
        setAboutOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeAbout();
    };
    window.addEventListener("pointerdown", dismissAbout);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", dismissAbout);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [aboutOpen, closeAbout]);

  useEffect(() => {
    if (!performanceOpen) return;
    const dismissPerformance = (event: PointerEvent) => {
      if (!performanceHudRef.current?.contains(event.target as Node)) {
        setPerformanceOpen(false);
      }
    };
    window.addEventListener("pointerdown", dismissPerformance);
    return () => window.removeEventListener("pointerdown", dismissPerformance);
  }, [performanceOpen]);

  useEffect(() => {
    if (!prebuiltsOpen) return;
    const dismissPrebuilts = (event: PointerEvent) => {
      if (!prebuiltMenuRef.current?.contains(event.target as Node)) {
        closePrebuilts();
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closePrebuilts();
      requestAnimationFrame(() => prebuiltButtonRef.current?.focus());
    };
    window.addEventListener("pointerdown", dismissPrebuilts);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", dismissPrebuilts);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [closePrebuilts, prebuiltsOpen]);

  useEffect(() => cancelPrebuiltClose, [cancelPrebuiltClose]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
      setTransportStatus("");
    } catch {
      setTransportStatus("Full screen is unavailable in this browser.");
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    const wakeLock = (navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<ScreenWakeLock> };
    }).wakeLock;
    if (!wakeLock) return;
    try {
      const sentinel = await wakeLock.request("screen");
      if (!document.fullscreenElement || wakeLockRef.current) {
        await sentinel.release();
        return;
      }
      wakeLockRef.current = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
      });
    } catch {
      // Fullscreen remains available when the browser declines the wake lock.
    }
  }, []);

  const toggleMusic = useCallback(async () => {
    if (musicPlaying) {
      musicRef.current?.stop();
      setMusicPlaying(false);
      setTransportStatus("Generative score muted.");
      return;
    }
    try {
      const music = musicRef.current ?? new AmbientOrgan();
      musicRef.current = music;
      music.setVolume(musicVolume);
      music.setIntensity(getMusicIntensity(configRef.current, runningRef.current));
      const started = await music.start();
      setMusicPlaying(started);
      if (started) {
        setTransportStatus("Music follows the swarm.");
      }
    } catch {
      setMusicPlaying(false);
      setTransportStatus("Web Audio is unavailable in this browser.");
    }
  }, [musicPlaying, musicVolume]);

  useEffect(() => {
    let cancelled = false;
    const music = musicRef.current ?? new AmbientOrgan();
    musicRef.current = music;
    music.setVolume(0.38);
    music.setIntensity(getMusicIntensity(configRef.current, runningRef.current));
    void music.start({ autoplay: true }).then((started) => {
      if (!cancelled && started) setMusicPlaying(true);
    }).catch(() => {
      // The Music control remains available when autoplay is unavailable.
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    musicRef.current?.setTrack(activeTrack);
  }, [activeTrack]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") keyboardNavigation.current = true;
      if (
        event.key === "," &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey
      ) {
        event.preventDefault();
        toggleCustom();
        return;
      }
      if (event.key === "Escape" && performanceOpen) {
        setPerformanceOpen(false);
        requestAnimationFrame(() => performanceButtonRef.current?.focus());
        return;
      }

      if (event.key === "Escape") {
        setCustomOpen(false);
        canvasRef.current?.focus({ preventScroll: true });
        return;
      }
      const target = event.target;
      const textEditingInput = target instanceof HTMLInputElement && ![
        "button",
        "checkbox",
        "radio",
        "range",
      ].includes(target.type);
      if (
        textEditingInput ||
        (target instanceof HTMLSelectElement && (keyboardNavigation.current || event.code !== "Space")) ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable) ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      if (event.code === "Space") {
        // Preserve native Space activation when tabbing through the controls.
        if (keyboardNavigation.current && target instanceof HTMLElement &&
            target.matches("button, summary, input[type=checkbox], input[type=radio]")) return;
        event.preventDefault();
        if (!event.repeat) toggleRunning();
      } else if (event.repeat) {
        return;
      } else if (key === "f") {
        event.preventDefault();
        void toggleFullscreen();
      } else if (key === "m") {
        event.preventDefault();
        void toggleMusic();
      } else if (key === "n") {
        reset();
      } else if (key === "r") {
        selectRandomPrebuilt();
      } else if (["2", "3", "4"].includes(key)) {
        const dimensions = Number(key) as SimulationConfig["dimensions"];
        if (configRef.current.ecology && dimensions > 2) setEcologyEnabled(false);
        setActiveMode("custom");
        updateCustom("dimensions", dimensions);
      } else if (key === "+" || key === "=" || key === "-") {
        framing.current.scroll(key === "-" ? 120 : -120);
      } else if (key === "0") {
        resetView();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    performanceOpen,
    reset,
    resetView,
    selectRandomPrebuilt,
    setEcologyEnabled,
    toggleCustom,
    toggleFullscreen,
    toggleMusic,
    toggleRunning,
    updateCustom,
  ]);

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setFullscreenActive(active);
      setHudVisible(true);
      if (active) {
        void acquireWakeLock();
      } else {
        const sentinel = wakeLockRef.current;
        wakeLockRef.current = null;
        void sentinel?.release();
      }
    };
    onFullscreenChange();
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, [acquireWakeLock]);

  useEffect(() => {
    const reacquireWakeLock = () => {
      if (
        document.visibilityState === "visible" &&
        document.fullscreenElement &&
        !wakeLockRef.current
      ) {
        void acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", reacquireWakeLock);
    return () => {
      document.removeEventListener("visibilitychange", reacquireWakeLock);
      void wakeLockRef.current?.release();
      wakeLockRef.current = null;
    };
  }, [acquireWakeLock]);

  useEffect(() => {
    if (hideControls) {
      const restore = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setHideControls(false);
          setHudVisible(true);
        }
      };
      window.addEventListener("keydown", restore);
      return () => window.removeEventListener("keydown", restore);
    }
    if (customOpen) return;
    let hideTimer = window.setTimeout(() => setHudVisible(false), 10_000);
    const revealHud = () => {
      setHudVisible(true);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setHudVisible(false), 10_000);
    };
    window.addEventListener("pointermove", revealHud);
    window.addEventListener("pointerdown", revealHud);
    window.addEventListener("touchstart", revealHud, { passive: true });
    window.addEventListener("wheel", revealHud, { passive: true });
    window.addEventListener("keydown", revealHud);
    return () => {
      window.clearTimeout(hideTimer);
      window.removeEventListener("pointermove", revealHud);
      window.removeEventListener("pointerdown", revealHud);
      window.removeEventListener("touchstart", revealHud);
      window.removeEventListener("wheel", revealHud);
      window.removeEventListener("keydown", revealHud);
    };
  }, [customOpen, fullscreenActive, hideControls]);

  useEffect(() => {
    musicRef.current?.setIntensity(getMusicIntensity(config, running));
  }, [config, running]);

  useEffect(() => () => {
    void musicRef.current?.dispose();
    musicRef.current = null;
  }, []);

  const activePreset = PRESETS.find((preset) => preset.id === activeMode);
  const activeIsPrebuilt = PREBUILT_PRESETS.some((preset) => preset.id === activeMode);
  const customToolActive = interactionTool === "add" || interactionTool === "remove";
  const activeToolLabel = {
    hole: "Repel pulse",
    add: "Add dots",
    remove: "Remove dots",
    orbit: "Orbit",
  }[interactionTool];

  return (
    <main
      onPointerDownCapture={() => { keyboardNavigation.current = false; }}
      className={`simulation-shell ${hideControls ? "recording" : ""} ${!hudVisible ? "hud-hidden" : ""} ${aboutOpen ? "about-open" : ""}`}
    >
      <canvas
        ref={canvasRef}
        className={`dance-floor ${customToolActive ? "interactive" : ""} ${config.dimensions >= 3 && !customToolActive ? "orbitable" : ""} ${orbiting ? "orbiting" : ""}`}
        aria-label={
          config.dimensions >= 3
            ? `${config.dimensions}D dot field. ${customToolActive ? `${activeToolLabel} tool active. Alt-drag or secondary-drag to orbit.` : "Drag to orbit."}`
            : customToolActive
              ? `Interactive 2D dot field. ${activeToolLabel} tool active.`
              : "2D dot simulation"
        }
        aria-description="Ctrl-drag to repel dots. Escape restores hidden controls."
        data-generation={generation}
        tabIndex={0}
        onWheel={(event) => {
          if (event.ctrlKey || event.metaKey) return;
          const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? event.currentTarget.clientHeight : 1;
          framing.current.scroll(event.deltaY * unit);
        }}
        onPointerDown={beginCanvasGesture}
        onPointerMove={moveCanvasGesture}
        onPointerUp={endCanvasGesture}
        onPointerCancel={(event) => finishCanvasOrbit(event.pointerId)}
        onLostPointerCapture={(event) => finishCanvasOrbit(event.pointerId)}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event: ReactKeyboardEvent<HTMLCanvasElement>) => {
          if (customToolActive && event.key === "Enter") {
            event.preventDefault();
            applyInteraction(0, 0);
          } else if (config.dimensions >= 3 && event.key.startsWith("Arrow")) {
            event.preventDefault();
            const rotation = viewRotationRef.current;
            const horizontal = event.key === "ArrowLeft"
              ? rotation.yaw - 0.08
              : event.key === "ArrowRight"
                ? rotation.yaw + 0.08
                : rotation.yaw;
            const vertical = event.key === "ArrowUp"
              ? rotation.pitch + 0.08
              : event.key === "ArrowDown"
                ? rotation.pitch - 0.08
                : rotation.pitch;
            if (config.dimensions === 4 && event.shiftKey) {
              const fourthYaw = event.key === "ArrowLeft"
                ? rotation.fourthYaw - 0.08
                : event.key === "ArrowRight"
                  ? rotation.fourthYaw + 0.08
                  : rotation.fourthYaw;
              const fourthPitch = event.key === "ArrowUp"
                ? rotation.fourthPitch + 0.08
                : event.key === "ArrowDown"
                  ? rotation.fourthPitch - 0.08
                  : rotation.fourthPitch;
              updateViewRotation(rotation.yaw, rotation.pitch, fourthYaw, fourthPitch);
            } else {
              updateViewRotation(horizontal, vertical);
            }
          }
        }}
      />

      {customToolActive && !customOpen && (
        <button
          type="button"
          className="active-tool-indicator"
          onClick={toggleCustom}
          aria-label={`${activeToolLabel} active. Open custom controls.`}
        >
          <span>{activeToolLabel}</span>
          <kbd>⌃,</kbd>
        </button>
      )}

      <header className="masthead">
        <div className="brand-lockup">
          <p className="eyebrow">
            {engineLabel} · {maximumCount.toLocaleString("en-US")} max
          </p>
          <h1>Dancing Dots</h1>
        </div>

        <nav className="mode-menu" aria-label="Simulation type">
          <button
            type="button"
            className={activeMode === ORIGINAL_PRESET.id ? "active" : ""}
            aria-pressed={activeMode === ORIGINAL_PRESET.id}
            onClick={() => selectMode(ORIGINAL_PRESET.id)}
          >
            {ORIGINAL_PRESET.label}
          </button>
          <div
            ref={prebuiltMenuRef}
            className="prebuilt-menu"
            onPointerEnter={(event) => {
              if (event.pointerType !== "mouse") return;
              cancelPrebuiltClose();
              setPrebuiltsOpen(true);
            }}
            onPointerLeave={preservePrebuiltsForPointerIntent}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                closePrebuilts();
              }
            }}
          >
            <button
              ref={prebuiltButtonRef}
              type="button"
              className={`prebuilt-trigger ${activeIsPrebuilt ? "active" : ""}`}
              aria-pressed={activeIsPrebuilt}
              aria-haspopup="menu"
              aria-expanded={prebuiltsOpen}
              aria-controls="prebuilt-preset-menu"
              onClick={selectRandomPrebuilt}
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown") return;
                event.preventDefault();
                setPrebuiltsOpen(true);
                requestAnimationFrame(() => {
                  prebuiltMenuRef.current
                    ?.querySelector<HTMLButtonElement>(".prebuilt-dropdown button")
                    ?.focus();
                });
              }}
            >
              <span>Prebuilts</span>
              <span className="menu-arrow" aria-hidden="true">
                {prebuiltsOpen ? "▲" : "▼"}
              </span>
            </button>
            <div
              ref={prebuiltDropdownRef}
              id="prebuilt-preset-menu"
              className="prebuilt-dropdown"
              role="menu"
              aria-label="Named prebuilt simulations"
              hidden={!prebuiltsOpen}
              onKeyDown={(event) => {
                if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                  return;
                }
                const items = Array.from(
                  event.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
                );
                const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
                let nextIndex = currentIndex;
                if (event.key === "Home") nextIndex = 0;
                if (event.key === "End") nextIndex = items.length - 1;
                if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % items.length;
                if (event.key === "ArrowUp") {
                  nextIndex = (currentIndex - 1 + items.length) % items.length;
                }
                event.preventDefault();
                items[nextIndex]?.focus();
              }}
            >
              {PREBUILT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitem"
                  className={activeMode === preset.id ? "active" : ""}
                  aria-current={activeMode === preset.id ? "true" : undefined}
                  onClick={() => selectMode(preset.id)}
                >
                  <span>{preset.label}</span>
                  <small>{preset.summary}</small>
                </button>
              ))}
            </div>
          </div>
          {SPECIAL_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={activeMode === preset.id ? "active" : ""}
              aria-pressed={activeMode === preset.id}
              onClick={() => selectMode(preset.id)}
            >
              {preset.label}
            </button>
          ))}
        </nav>
      </header>

      <section className="mode-caption" aria-live="polite">
        <p className="mode-number">
          {activeMode === "custom"
            ? String(PRESETS.length + 1).padStart(2, "0")
            : String(PRESETS.findIndex((item) => item.id === activeMode) + 1).padStart(
                2,
                "0",
              )}
        </p>
        <div>
          <h2>
            {activePreset?.label ?? "Custom rule"}
            <span className="dimension-mark">{config.dimensions}D</span>
          </h2>
          <p className="mode-summary">
            {activePreset?.summary ??
              "Set relationship functions, churn, ecology, forces, and interactive canvas tools."}
          </p>
          {config.dimensions === 4 && (
            <p className="fourth-dimension-cue">
              <span className="w-negative" /> W− cool rings
              <span className="w-positive" /> W+ warm solids
            </p>
          )}
        </div>
      </section>

      <button
        type="button"
        className="controls-trigger"
        aria-expanded={customOpen}
        aria-controls="custom-rules-panel"
        onClick={toggleCustom}
      >
        <span aria-hidden="true">{customOpen ? "×" : "+"}</span>{customOpen ? "Close" : "Controls"}
      </button>
      <aside
        hidden={!customOpen}
        id="custom-rules-panel"
        className="custom-panel"
        aria-label="Simulation controls"
      >
        <div className="panel-body">
          <div className="quick-actions">
            <button type="button" onClick={toggleRunning} aria-pressed={!running}>
              <ControlIcon name={running ? "pause" : "play"} />{running ? "Pause" : "Play"}
              <kbd aria-hidden="true">Space</kbd>
            </button>
            <button type="button" onClick={() => reset()}>
              <ControlIcon name="restart" />New dance
              <kbd aria-hidden="true">N</kbd>
            </button>
            <button type="button" onClick={() => void toggleFullscreen()} aria-pressed={fullscreenActive}>
              <ControlIcon name="full" />{fullscreenActive ? "Exit full screen" : "Full screen"}
              <kbd aria-hidden="true">F</kbd>
            </button>
          </div>
          {config.dimensions >= 3 && (
            <div className="camera-controls">
              <button type="button" aria-pressed={spinning} onClick={() => setSpinning(!spinning)}>
                <ControlIcon name="spin" />{spinning ? "Stop spin" : "Spin"}
              </button>
              <button type="button" onClick={() => updateViewRotation(0, -Math.PI / 2, 0, 0)}><ControlIcon name="top" />Top</button>
              <button type="button" onClick={resetView}><ControlIcon name="reset" />Reset</button>
            </div>
          )}
          <p className="gesture-tip">
            {config.dimensions >= 3 && "Drag to orbit. "}
            {config.dimensions === 4 && "Shift-drag to turn through W. "}
            Scroll to zoom. Press 0 to reset the view. <kbd>Ctrl</kbd> + drag to repel. Space to pause or play.
          </p>
          <details name="settings">
            <summary><ControlIcon name="sound" />Music & volume</summary>
            <div className="audio-controls">
              <button type="button" onClick={() => void toggleMusic()} aria-pressed={musicPlaying}>
                <ControlIcon name="sound" />{musicPlaying ? "Mute" : "Music"}
                <kbd aria-hidden="true">M</kbd>
              </button>
              <label className="track-choice">
                Track
                <select value={track} onChange={(event) => setTrack(event.target.value as typeof track)}>
                  <option value="auto">Auto · {activeTrack === "prism" ? "Prism" : "Organ"}</option>
                  <option value="organ">Organ</option>
                  <option value="prism">Prism</option>
                </select>
              </label>
              <label className="audio-volume" htmlFor="music-volume">
                <span>Volume</span>
                <input
                  id="music-volume"
                  type="range"
                  min={0}
                  max={1}
                  step="any"
                  value={musicVolume}
                  onChange={(event) => {
                    const volume = Number(event.target.value);
                    setMusicVolume(volume);
                    musicRef.current?.setVolume(volume);
                  }}
                />
                <output htmlFor="music-volume">{Math.round(musicVolume * 100)}%</output>
              </label>
            </div>
          </details>
          <details name="settings">
            <summary><ControlIcon name="dots" />Dots & motion</summary>
            <CountControl
              key={config.count}
              value={config.count}
              maximum={maximumCount}
              onChange={(value) => updateCustom("count", value)}
            />
            <RangeControl
              label="Speed"
              configKey="speed"
              value={config.speed}
              min={0.1}
              max={4}
              onChange={updateCustom}
            />
            <RangeControl
              label="Dot size"
              configKey="pointSize"
              value={config.pointSize}
              min={0.5}
              max={3}
              onChange={updateCustom}
            />
            <RangeControl
              label="Trails"
              configKey="trail"
              value={config.trail}
              min={0}
              max={0.9}
              onChange={updateCustom}
            />

            <div className="palette-row" role="group" aria-label="Dot colour">
              <span>Colour</span>
              {(["chalk", "ember", "ice"] as const).map((palette) => (
                <button
                  key={palette}
                  type="button"
                  className={`palette ${palette} ${config.palette === palette ? "active" : ""}`}
                  aria-label={palette}
                  aria-pressed={config.palette === palette}
                  onClick={() => updateCustom("palette", palette)}
                />
              ))}
            </div>
          </details>
          <details name="settings">
            <summary><ControlIcon name="rules" />Rules & ecology</summary>
            <div className="select-row">
              <label htmlFor="dimensions">Dimensions</label>
              <select
                id="dimensions"
                value={config.dimensions}
                onChange={(event) =>
                  updateCustom(
                    "dimensions",
                    Number(event.target.value) as SimulationConfig["dimensions"],
                  )
                }
                disabled={engineLabel === "CPU fallback" || config.ecology}
              >
                <option value={2}>2D plane</option>
                <option value={3}>3D space</option>
                <option value={4}>4D projection</option>
              </select>
            </div>

            <div className="select-row">
              <label htmlFor="topology">Relationships</label>
              <select
                id="topology"
                value={config.topology}
                onChange={(event) =>
                  updateCustom("topology", event.target.value as Topology)
                }
              >
                <option value="random">Random</option>
                <option value="ring">Chained ring</option>
                <option value="cliques">Friend cliques</option>
                <option value="formula">Index formulas</option>
              </select>
            </div>

            {config.topology === "formula" && (
              <div className="formula-editor">
                <p className="section-label">Relationship functions</p>
                <label htmlFor="friend-rule">Friend index</label>
                <input
                  id="friend-rule"
                  value={ruleDrafts.friend}
                  spellCheck={false}
                  onChange={(event) =>
                    setRuleDrafts((value) => ({ ...value, friend: event.target.value }))
                  }
                />
                <label htmlFor="enemy-rule">Enemy index</label>
                <input
                  id="enemy-rule"
                  value={ruleDrafts.enemy}
                  spellCheck={false}
                  onChange={(event) =>
                    setRuleDrafts((value) => ({ ...value, enemy: event.target.value }))
                  }
                />
                <p className="formula-help">
                  i = this dot, n = population, r = random index. Use + - * / % and parentheses.
                </p>
                <button type="button" onClick={applyRelationshipRules}>
                  Apply functions
                </button>
                {ruleError && <p className="formula-error" role="alert">{ruleError}</p>}
              </div>
            )}

            <label className="toggle-row">
              <span>
                Ecology
                <small>Conserve atoms through feeding and bursts</small>
              </span>
              <input
                type="checkbox"
                checked={config.ecology}
                onChange={(event) => setEcologyEnabled(event.target.checked)}
              />
            </label>

            <RangeControl
              label="Centre scale"
              configKey="contraction"
              value={config.contraction}
              min={0.97}
              max={1.01}
              onChange={updateCustom}
              help="Below 1.000 contracts toward the centre. Above 1.000 expands outward."
              extentLabels={["0.970 contract", "1.000 neutral", "1.010 expand"]}
            />
            <RangeControl
              label="Friend pull"
              configKey="friendStep"
              value={config.friendStep}
              min={0}
              max={0.08}
              onChange={updateCustom}
            />
            <RangeControl
              label="Enemy push"
              configKey="enemyStep"
              value={config.enemyStep}
              min={0}
              max={0.05}
              onChange={updateCustom}
            />
            <RangeControl
              label="Random rewiring"
              configKey="rewireChance"
              value={config.rewireChance}
              min={0}
              max={1}
              onChange={updateCustom}
              help="Gradually replaces fixed friend and enemy links with random ones."
            />
            <RangeControl
              label="Churn / second"
              configKey="churnRate"
              value={config.churnRate}
              min={0}
              max={120}
              onChange={updateCustom}
            />
            <p className="control-note">Each event replaces one dot with a new one.</p>
          </details>
          <details name="settings">
            <summary><ControlIcon name="pointer" />Canvas tools</summary>
            <div className="interaction-editor">
              <p className="section-label">Canvas tool</p>
              <div className="tool-picker" role="group" aria-label="Canvas interaction">
                {(
                  [
                    ["hole", "Navigate"],
                    ["add", "Add dots"],
                    ["remove", "Remove dots"],
                  ] as const
                ).map(([tool, label]) => (
                  <button
                    key={tool}
                    type="button"
                    className={interactionTool === tool ? "active" : ""}
                    aria-pressed={interactionTool === tool}
                    onClick={() => selectInteractionTool(tool)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {interactionTool !== "orbit" && (
                <>
                  <div className="range-label">
                    <label htmlFor="brush-radius">Brush radius</label>
                    <output htmlFor="brush-radius">{brushRadius.toFixed(2)}</output>
                  </div>
                  <input
                    id="brush-radius"
                    type="range"
                    min={0.08}
                    max={1.2}
                    step="any"
                    value={brushRadius}
                    onChange={(event) => setBrushRadius(Number(event.target.value))}
                  />
                  <button
                    type="button"
                    className="apply-center"
                    onClick={() => applyInteraction(0, 0)}
                  >
                    {interactionTool === "hole" ? "Repel at centre" : "Apply at centre"}
                  </button>
                </>
              )}
              <p className="interaction-help">Navigate keeps the canvas free for orbiting. Add and remove paint directly on the swarm. Hold Alt to orbit while painting.</p>
              <p className="interaction-status" role="status">{interactionStatus}</p>
            </div>
          </details>
          {transportStatus && <p className="transport-status" role="status">{transportStatus}</p>}
        </div>
      </aside>

      {aboutOpen && (
        <aside
          ref={aboutPanelRef}
          id="about-panel"
          className="about-panel"
          aria-labelledby="about-title"
        >
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Origins and extensions</p>
              <h2 id="about-title">About this dance</h2>
            </div>
            <button
              type="button"
              className="panel-close"
              onClick={closeAbout}
              aria-label="Close about"
            >
              ×
            </button>
          </div>
          <div className="about-body">
            <p className="about-intro">
              Dancing Dots adapts Simon Woods&apos; friends-and-enemies swarm for the
              browser. Each dot moves toward a friend, away from an enemy, and slightly
              toward the centre. The controls extend that small rule into new dimensions,
              relationships, ecologies, and sound.
            </p>
            <a
              className="about-home"
              href="https://morgaes.is/"
              target="_blank"
              rel="noreferrer"
            >
              <span>
                <small>Made by</small>
                morgaes.is
              </span>
              <span aria-hidden="true">↗</span>
            </a>
            <section className="about-sources" aria-labelledby="sources-title">
              <h3 id="sources-title">Sources and further reading</h3>
              <ul>
                <li>
                  <a
                    href="https://community.wolfram.com/groups/-/m/t/122095"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <strong>Dancing with friends and enemies</strong>
                    <span>Simon Woods&apos; original Mathematica rule and discussion.</span>
                  </a>
                </li>
                <li>
                  <a
                    href="https://x.com/IsaacKing314/status/2086721066106253347"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <strong>Isaac King&apos;s post</strong>
                    <span>The post that prompted this browser version.</span>
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.red3d.com/cwr/papers/1987/boids.html"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <strong>Flocks, Herds, and Schools</strong>
                    <span>Craig Reynolds&apos; 1987 Boids paper on emergent group motion.</span>
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.shadertoy.com/view/7XB3zd"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <strong>Particle depth study</strong>
                    <span>A visual reference for foreground scale and atmospheric depth cues.</span>
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.ventrella.com/Clusters/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <strong>Clusters</strong>
                    <span>Jeffrey Ventrella&apos;s particle ecosystems of attraction and repulsion.</span>
                  </a>
                </li>
                <li>
                  <a
                    href="https://bingdev.binghamton.edu/sayama/SwarmChemistry/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <strong>Swarm Chemistry</strong>
                    <span>Hiroki Sayama&apos;s heterogeneous swarms and emergent patterns.</span>
                  </a>
                </li>
              </ul>
            </section>
          </div>
        </aside>
      )}

      <footer className="simulation-footer">
        <div className="footer-left">
          {config.ecology ? (
            <p>Colony size shows constituent atoms · every death bursts back into units</p>
          ) : (
            <p>
              {config.dimensions}D · x′ = {config.contraction.toFixed(3)}x +{" "}
              {config.friendStep.toFixed(3)}f − {config.enemyStep.toFixed(3)}e
            </p>
          )}
          <div
            ref={performanceHudRef}
            className={`performance-hud ${performanceOpen ? "open" : ""}`}
          >
            {performanceOpen && performanceMetrics && (
              <div
                id="performance-details"
                className="performance-details"
                aria-label="Performance details"
              >
                <div><span>Renderer</span><strong>{performanceMetrics.renderer}</strong></div>
                <div><span>Population</span><strong>{performanceMetrics.dots.toLocaleString("en-US")}</strong></div>
                <div><span>Frame</span><strong>{performanceMetrics.frameMilliseconds.toFixed(2)} ms</strong></div>
                <div><span>Updates</span><strong>{Math.round(performanceMetrics.updatesPerSecond)}/s</strong></div>
                <div>
                  <span>Render</span>
                  <strong>
                    {performanceMetrics.renderWidth}×{performanceMetrics.renderHeight} · {performanceMetrics.pixelRatio.toFixed(2)} dpr
                  </strong>
                </div>
                {performanceMetrics.textureSize > 0 && (
                  <div>
                    <span>State texture</span>
                    <strong>{performanceMetrics.textureSize}² · {performanceMetrics.estimatedBufferMegabytes.toFixed(1)} MB est.</strong>
                  </div>
                )}
                {config.dimensions >= 3 && (
                  <div>
                    <span>{config.dimensions === 4 ? "Camera XY / W" : "Camera"}</span>
                    <strong>
                      {(viewRotation.yaw * 180 / Math.PI).toFixed(0)}° / {(viewRotation.pitch * 180 / Math.PI).toFixed(0)}°
                      {config.dimensions === 4 && (
                        <> · {(viewRotation.fourthYaw * 180 / Math.PI).toFixed(0)}° / {(viewRotation.fourthPitch * 180 / Math.PI).toFixed(0)}°</>
                      )}
                    </strong>
                  </div>
                )}
              </div>
            )}
            <button
              ref={performanceButtonRef}
              type="button"
              className="performance-summary"
              aria-expanded={performanceOpen}
              aria-controls="performance-details"
              onClick={() => {
                setAboutOpen(false);
                setPerformanceOpen((open) => !open);
              }}
              title="Show performance details"
            >
              {performanceMetrics
                ? `${performanceMetrics.fps.toFixed(0)} fps · ${performanceMetrics.frameMilliseconds.toFixed(1)} ms · ${config.dimensions}D`
                : `measuring · ${config.dimensions}D`}
            </button>
          </div>
        </div>
        <div className="footer-actions">
          <button
            ref={aboutButtonRef}
            type="button"
            className="about-trigger"
            aria-expanded={aboutOpen}
            aria-controls="about-panel"
            onClick={toggleAbout}
          >
            About
            <span aria-hidden="true">{aboutOpen ? "×" : "○"}</span>
          </button>
          <p className="generation" aria-live="polite">
            Dance {String(generation).padStart(2, "0")}
          </p>
        </div>
      </footer>
    </main>
  );
}

type RangeControlProps<Key extends keyof SimulationConfig> = {
  label: string;
  configKey: Key;
  value: Extract<SimulationConfig[Key], number>;
  min: number;
  max: number;
  help?: string;
  extentLabels?: string[];
  onChange: <ChangedKey extends keyof SimulationConfig>(
    key: ChangedKey,
    value: SimulationConfig[ChangedKey],
  ) => void;
};

function CountControl({
  value,
  maximum,
  onChange,
}: {
  value: number;
  maximum: number;
  onChange: (value: number) => void;
}) {
  const [pendingValue, setPendingValue] = useState(value);
  const maximumExponent = Math.log10(maximum);
  const sliderValue = Math.min(Math.log10(pendingValue), maximumExponent);

  const commit = () => {
    if (pendingValue !== value) onChange(pendingValue);
  };

  return (
    <div className="range-control count-control">
      <div className="range-label">
        <label htmlFor="control-count">Dots</label>
        <output htmlFor="control-count">
          {pendingValue.toLocaleString("en-US")}
        </output>
      </div>
      <input
        id="control-count"
        type="range"
        min={2}
        max={maximumExponent}
        step={0.01}
        value={sliderValue}
        onChange={(event) => {
          const rawValue = 10 ** Number(event.target.value);
          const increment = rawValue < 10_000 ? 100 : rawValue < 100_000 ? 1000 : 10_000;
          setPendingValue(
            Math.min(
              maximum,
              Math.max(100, Math.round(rawValue / increment) * increment),
            ),
          );
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <div className="range-extents" aria-hidden="true">
        <span>100</span>
        <span>{maximum.toLocaleString("en-US")}</span>
      </div>
    </div>
  );
}

function RangeControl<Key extends keyof SimulationConfig>({
  label,
  configKey,
  value,
  min,
  max,
  help,
  extentLabels,
  onChange,
}: RangeControlProps<Key>) {
  const id = `control-${String(configKey)}`;
  return (
    <div className="range-control">
      <div className="range-label">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{formatValue(configKey, value)}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step="any"
        value={value}
        onChange={(event) =>
          onChange(configKey, Number(event.target.value) as SimulationConfig[Key])
        }
      />
      {extentLabels && (
        <div className="range-extents" aria-hidden="true">
          {extentLabels.map((label) => <span key={label}>{label}</span>)}
        </div>
      )}
      {help && <small className="range-help">{help}</small>}
    </div>
  );
}
