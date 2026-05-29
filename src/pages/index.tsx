import Head from "next/head";
import type { CSSProperties } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

type CellType = "animal" | "plant";
type Tonicity = "hypotonic" | "isotonic" | "hypertonic";
type Direction = "in" | "out" | "balanced";
type CellPhase =
  | "stable"
  | "swelling"
  | "hemolysis"
  | "crenation"
  | "turgid"
  | "flaccid"
  | "plasmolysis";

type CssVars = CSSProperties & Record<string, string | number>;

type SimulationState = {
  volume: number;
  cellSolute: number;
  leakedSolute: number;
  damage: number;
  elapsed: number;
  ruptured: boolean;
};

type OsmosisMetrics = {
  insideOsmolarity: number;
  outsideOsmolarity: number;
  osmoticGradient: number;
  osmoticPressureKPa: number;
  pressureResistance: number;
  effectiveDrive: number;
  surfaceAreaFactor: number;
  waterFlux: number;
  direction: Direction;
  fluxStrength: number;
  membraneStrain: number;
  membraneLeak: number;
  plantPressure: number;
  hemolysisProgress: number;
  plasmolysisProgress: number;
  crenationProgress: number;
};

type Phenomenon = {
  phase: CellPhase;
  title: string;
  description: string;
  meter: number;
};

type OsmoticPreset = {
  label: string;
  shortLabel: string;
  osmolarity: number;
  permeability: number;
  context: string;
  bathLabel: string;
  summary: string;
};

const osmoticPressurePerMosm = 2.48;

const osmoticProfiles: Record<CellType, Record<Tonicity, OsmoticPreset>> = {
  animal: {
    hypotonic: {
      label: "저장액",
      shortLabel: "저장",
      osmolarity: 180,
      permeability: 0.86,
      context: "묽은 식염수",
      bathLabel: "묽음",
      summary: "물에 가까운 묽은 환경이라 적혈구가 빠르게 팽창해.",
    },
    isotonic: {
      label: "등장액",
      shortLabel: "등장",
      osmolarity: 300,
      permeability: 0.72,
      context: "0.9% 생리식염수",
      bathLabel: "체액과 비슷함",
      summary: "체액과 비슷해서 적혈구 모양이 거의 유지돼.",
    },
    hypertonic: {
      label: "고장액",
      shortLabel: "고장",
      osmolarity: 540,
      permeability: 0.72,
      context: "진한 식염수",
      bathLabel: "진함",
      summary: "바깥이 진해서 물이 빠져나가 적혈구가 쭈그러져.",
    },
  },
  plant: {
    hypotonic: {
      label: "저장액",
      shortLabel: "저장",
      osmolarity: 80,
      permeability: 0.48,
      context: "담수/빗물",
      bathLabel: "매우 묽음",
      summary: "담수에 가까워 물이 들어오지만 세포벽이 터짐을 막아.",
    },
    isotonic: {
      label: "등장액",
      shortLabel: "등장",
      osmolarity: 390,
      permeability: 0.42,
      context: "세포액과 비슷한 배지",
      bathLabel: "세포액과 비슷함",
      summary: "세포액과 비슷해 팽압 변화가 크지 않아.",
    },
    hypertonic: {
      label: "고장액",
      shortLabel: "고장",
      osmolarity: 720,
      permeability: 0.5,
      context: "진한 소금물",
      bathLabel: "매우 진함",
      summary: "진한 소금물이라 원형질막이 세포벽에서 떨어져.",
    },
  },
};

const cellLabels: Record<CellType, string> = {
  animal: "동물세포",
  plant: "식물세포",
};

const cellModelLabels: Record<CellType, string> = {
  animal: "적혈구 모형",
  plant: "세포벽 있는 식물세포",
};

const baseSolute: Record<CellType, number> = {
  animal: 300,
  plant: 390,
};

const volumeLimits: Record<CellType, { min: number; max: number }> = {
  animal: { min: 0.52, max: 1.42 },
  plant: { min: 0.56, max: 1.04 },
};

const animalRuptureVolume = 1.28;
const animalLysisVolume = 1.36;
const plantWallContactVolume = 0.84;

const waterParticles = Array.from({ length: 64 }, (_, index) => ({
  left: `${4 + ((index * 37) % 92)}%`,
  top: `${6 + ((index * 53) % 84)}%`,
  delay: `${-((index * 0.23) % 5.6).toFixed(2)}s`,
  duration: `${3.8 + (index % 9) * 0.3}s`,
  size: 3 + (index % 4),
}));

const soluteParticles = Array.from({ length: 78 }, (_, index) => ({
  left: `${4 + ((index * 29) % 92)}%`,
  top: `${6 + ((index * 41) % 84)}%`,
  size: 3 + (index % 4),
}));

const intracellularSolutes = Array.from({ length: 32 }, (_, index) => ({
  left: `${15 + ((index * 31) % 68)}%`,
  top: `${15 + ((index * 43) % 68)}%`,
  size: 3 + (index % 3),
}));

const hemoglobinParticles = Array.from({ length: 44 }, (_, index) => {
  const angle = (index / 44) * Math.PI * 2;
  const radius = 10 + (index % 6) * 7;

  return {
    left: `${50 + Math.cos(angle) * radius}%`,
    top: `${50 + Math.sin(angle) * radius}%`,
    delay: `${-((index * 0.17) % 3).toFixed(2)}s`,
    duration: `${2.6 + (index % 6) * 0.28}s`,
    size: 4 + (index % 5),
  };
});

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const smoothstep = (edge0: number, edge1: number, value: number) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const getInitialVolume = (cellType: CellType) => (cellType === "plant" ? 0.9 : 1);

const createInitialState = (cellType: CellType): SimulationState => ({
  volume: getInitialVolume(cellType),
  cellSolute: baseSolute[cellType],
  leakedSolute: 0,
  damage: 0,
  elapsed: 0,
  ruptured: false,
});

const getPlantPressure = (volume: number) => {
  if (volume <= plantWallContactVolume) return 0;

  const compression = clamp((volume - plantWallContactVolume) / 0.2, 0, 1);
  return 230 * Math.pow(compression, 1.55);
};

const getMembraneStrain = (volume: number) =>
  smoothstep(1.08, animalRuptureVolume, volume);

const getOsmosisMetrics = (
  cellType: CellType,
  outsideOsmolarity: number,
  state: SimulationState,
): OsmosisMetrics => {
  const insideOsmolarity = state.cellSolute / state.volume;
  const osmoticGradient = insideOsmolarity - outsideOsmolarity;
  const membraneStrain =
    cellType === "animal" ? getMembraneStrain(state.volume) : 0;
  const membraneLeak =
    cellType === "animal" ? Math.max(state.damage, state.ruptured ? 1 : 0) : 0;
  const plantPressure = cellType === "plant" ? getPlantPressure(state.volume) : 0;
  const membranePressure = cellType === "animal" ? 105 * membraneStrain * membraneStrain : 0;
  const pressureResistance = cellType === "plant" ? plantPressure : membranePressure;
  const effectiveDrive =
    cellType === "animal" && state.ruptured
      ? 0
      : osmoticGradient - pressureResistance;
  const surfaceAreaFactor = clamp(Math.pow(state.volume, 2 / 3), 0.62, 1.16);
  const waterFlux = effectiveDrive * surfaceAreaFactor;
  const direction: Direction =
    Math.abs(effectiveDrive) < 9 ? "balanced" : effectiveDrive > 0 ? "in" : "out";

  return {
    insideOsmolarity,
    outsideOsmolarity,
    osmoticGradient,
    osmoticPressureKPa: osmoticGradient * osmoticPressurePerMosm,
    pressureResistance,
    effectiveDrive,
    surfaceAreaFactor,
    waterFlux,
    direction,
    fluxStrength: clamp(Math.abs(effectiveDrive) / 170, 0, 1),
    membraneStrain,
    membraneLeak,
    plantPressure,
    hemolysisProgress:
      cellType === "animal"
        ? Math.max(
            smoothstep(1.16, animalLysisVolume, state.volume),
            state.damage,
            state.ruptured ? 1 : 0,
          )
        : 0,
    plasmolysisProgress:
      cellType === "plant"
        ? smoothstep(plantWallContactVolume, 0.62, state.volume)
        : 0,
    crenationProgress:
      cellType === "animal" ? smoothstep(0.86, 0.62, state.volume) : 0,
  };
};

const advanceState = (
  state: SimulationState,
  cellType: CellType,
  outsideOsmolarity: number,
  permeability: number,
  deltaSeconds: number,
): SimulationState => {
  const metrics = getOsmosisMetrics(cellType, outsideOsmolarity, state);

  if (cellType === "animal" && (state.ruptured || state.damage >= 1)) {
    const leakRate = clamp(deltaSeconds * (0.42 + state.damage * 0.34), 0, 0.28);
    const leakedSolute = state.cellSolute * leakRate;
    const remainingSolute = Math.max(95, state.cellSolute - leakedSolute);
    const ghostTarget = clamp(0.9 + (remainingSolute / 300) * 0.18, 0.86, 1.08);
    const volume =
      state.volume + (ghostTarget - state.volume) * clamp(deltaSeconds * 0.9, 0, 0.18);

    return {
      volume,
      cellSolute: remainingSolute,
      leakedSolute: state.leakedSolute + leakedSolute,
      damage: 1,
      elapsed: state.elapsed + deltaSeconds,
      ruptured: true,
    };
  }

  const hydraulicRate = cellType === "plant" ? 0.00135 : 0.00175;
  const leakDamping = 1 - metrics.hemolysisProgress * 0.28;
  const volumeDelta =
    metrics.waterFlux * permeability * hydraulicRate * leakDamping * deltaSeconds;
  const limits = volumeLimits[cellType];
  const volume = clamp(state.volume + volumeDelta, limits.min, limits.max);

  const damageGain =
    cellType === "animal"
      ? smoothstep(1.18, animalLysisVolume, volume) *
        clamp(metrics.effectiveDrive / 165, 0, 1) *
        deltaSeconds *
        0.68
      : 0;
  const damage = clamp(state.damage + damageGain, 0, 1);
  const ruptured =
    cellType === "animal" && (damage >= 1 || volume >= animalLysisVolume);

  return {
    ...state,
    volume,
    damage,
    elapsed: state.elapsed + deltaSeconds,
    ruptured,
  };
};

const getPredictedEndpoint = (
  cellType: CellType,
  outsideOsmolarity: number,
): { label: string; volume: number } => {
  if (cellType === "animal") {
    const freeVolume = baseSolute.animal / outsideOsmolarity;

    if (freeVolume >= animalRuptureVolume) {
      return { label: "용혈 후 ghost", volume: 1.02 };
    }

    if (freeVolume < 0.86) {
      return {
        label: "쭈그러짐",
        volume: clamp(freeVolume, volumeLimits.animal.min, 0.86),
      };
    }

    return { label: "삼투 평형", volume: clamp(freeVolume, 0.86, 1.2) };
  }

  let bestVolume = getInitialVolume("plant");
  let bestDrive = Number.POSITIVE_INFINITY;

  for (let step = 0; step <= 240; step += 1) {
    const volume = volumeLimits.plant.min + (step / 240) * (volumeLimits.plant.max - volumeLimits.plant.min);
    const trialState = {
      ...createInitialState("plant"),
      volume,
    };
    const drive = Math.abs(getOsmosisMetrics("plant", outsideOsmolarity, trialState).effectiveDrive);

    if (drive < bestDrive) {
      bestDrive = drive;
      bestVolume = volume;
    }
  }

  return {
    label: bestVolume < plantWallContactVolume ? "원형질 분리" : "팽압 평형",
    volume: bestVolume,
  };
};

const getDirectionLabel = (direction: Direction) =>
  direction === "in"
    ? "물이 세포 안으로"
    : direction === "out"
      ? "물이 세포 밖으로"
      : "순이동 거의 없음";

const describeInsideState = (cellType: CellType, insideOsmolarity: number) => {
  const baseline = baseSolute[cellType] / getInitialVolume(cellType);
  const ratio = insideOsmolarity / baseline;

  if (ratio < 0.82) return "희석됨";
  if (ratio > 1.18) return "농축됨";
  return "기준 근처";
};

const describeFluxSpeed = (metrics: OsmosisMetrics) => {
  const magnitude = Math.abs(metrics.waterFlux);

  if (magnitude < 9) return "거의 멈춤";
  if (magnitude < 70) return "천천히";
  if (magnitude < 150) return "뚜렷함";
  return "빠름";
};

const getPhenomenon = (
  cellType: CellType,
  metrics: OsmosisMetrics,
  state: SimulationState,
): Phenomenon => {
  if (cellType === "animal") {
    if (state.ruptured || metrics.membraneLeak > 0.96) {
      return {
        phase: "hemolysis",
        title: "용혈 후 용질 누출",
        description: "막이 한 번 찢어져 내부 용질이 빠져나가고, 세포는 투명한 ghost cell처럼 남아.",
        meter: 1,
      };
    }

    if (metrics.hemolysisProgress > 0.54) {
      return {
        phase: "swelling",
        title: "용혈 임계 접근",
        description: "표면적 여유가 거의 사라져 막이 급격히 팽팽해지고 있어.",
        meter: metrics.hemolysisProgress,
      };
    }

    if (metrics.crenationProgress > 0.18) {
      return {
        phase: "crenation",
        title: "쭈그러짐",
        description: "물이 빠져나가면서 적혈구 표면에 불규칙한 주름이 생겨.",
        meter: metrics.crenationProgress,
      };
    }

    return {
      phase: "stable",
      title: "막 안정",
      description: "물이 밀고 들어오려는 힘을 세포막이 아직 버틸 수 있는 범위야.",
      meter: metrics.membraneStrain,
    };
  }

  if (metrics.plasmolysisProgress > 0.52) {
    return {
      phase: "plasmolysis",
      title: "원형질 분리",
      description: "팽압이 0에 가까워지고 원형질막이 세포벽에서 떨어져 중앙으로 수축해.",
      meter: metrics.plasmolysisProgress,
    };
  }

  if (metrics.plasmolysisProgress > 0.12) {
    return {
      phase: "flaccid",
      title: "팽압 상실",
      description: "세포벽을 밀던 압력이 사라져 원형질 분리가 시작되는 구간이야.",
      meter: metrics.plasmolysisProgress,
    };
  }

  if (metrics.plantPressure > 120) {
    return {
      phase: "turgid",
      title: "팽윤",
      description: "물이 들어오지만 세포벽이 역압을 만들어 터지지 않고 단단해져.",
      meter: clamp(metrics.plantPressure / 230, 0, 1),
    };
  }

  return {
    phase: "stable",
    title: "팽압 평형",
    description: "물이 들어오려는 힘과 세포벽이 버티는 힘이 비슷해져 순이동이 작아졌어.",
    meter: clamp(metrics.plantPressure / 230, 0, 1),
  };
};

const formatPercent = (value: number) => `${Math.round(value * 100)}%`;

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
    </svg>
  );
}

function ResetIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5a7 7 0 1 1-6.2 3.8H3l3.9-4L11 8.8H8.3A4.7 4.7 0 1 0 12 7.3z" />
    </svg>
  );
}

function WaterIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.7 7.1 9.5a7 7 0 1 0 9.8 0zm0 16.1a4.4 4.4 0 0 1-4.4-4.4h2.1a2.3 2.3 0 0 0 2.3 2.3z" />
    </svg>
  );
}

function Home() {
  const [cellType, setCellType] = useState<CellType>("animal");
  const [tonicity, setTonicity] = useState<Tonicity>("hypotonic");
  const [speed, setSpeed] = useState(1);
  const [state, setState] = useState<SimulationState>(() => createInitialState("animal"));
  const [isPlaying, setIsPlaying] = useState(false);
  const lastFrameRef = useRef<number | null>(null);

  const selectedPreset = osmoticProfiles[cellType][tonicity];
  const outsideOsmolarity = selectedPreset.osmolarity;
  const permeability = selectedPreset.permeability;
  const metrics = useMemo(
    () => getOsmosisMetrics(cellType, outsideOsmolarity, state),
    [cellType, outsideOsmolarity, state],
  );
  const phenomenon = useMemo(
    () => getPhenomenon(cellType, metrics, state),
    [cellType, metrics, state],
  );
  const predictedEndpoint = useMemo(
    () => getPredictedEndpoint(cellType, outsideOsmolarity),
    [cellType, outsideOsmolarity],
  );

  const maxGap = Math.max(
    0.08,
    Math.abs(predictedEndpoint.volume - getInitialVolume(cellType)),
  );
  const equilibrium = clamp(
    1 - Math.abs(predictedEndpoint.volume - state.volume) / maxGap,
    0,
    1,
  );
  const isLysisEndpoint = predictedEndpoint.label.startsWith("용혈");
  const trajectoryProgress = isLysisEndpoint ? metrics.hemolysisProgress : equilibrium;
  const trajectoryLabel = isLysisEndpoint
    ? `용혈 위험 ${formatPercent(metrics.hemolysisProgress)}`
    : predictedEndpoint.label;
  const soluteCount = Math.round(
    clamp(outsideOsmolarity / 650, 0.16, 1) * soluteParticles.length,
  );
  const insideSoluteCount = Math.round(
    clamp(metrics.insideOsmolarity / 720, 0.15, 1) * intracellularSolutes.length,
  );
  const directionLabel = getDirectionLabel(metrics.direction);
  const flowClass = `flow-${metrics.direction}`;
  const stressLabel =
    cellType === "animal"
      ? state.ruptured
        ? "막 누출"
        : "막 압박"
      : metrics.plasmolysisProgress > 0.12
        ? "원형질 분리"
        : "팽압";
  const stressValue =
    cellType === "animal"
      ? state.ruptured
        ? metrics.membraneLeak
        : Math.max(metrics.membraneStrain, metrics.crenationProgress)
      : metrics.plasmolysisProgress > 0.12
        ? metrics.plasmolysisProgress
        : clamp(metrics.plantPressure / 230, 0, 1);
  const insideStateLabel = describeInsideState(cellType, metrics.insideOsmolarity);
  const fluxSpeedLabel = describeFluxSpeed(metrics);

  const stageStyle = {
    "--cell-scale":
      cellType === "animal" ? clamp(Math.sqrt(state.volume), 0.72, 1.2) : 1,
    "--rbc-y-scale": clamp(
      0.7 + metrics.membraneStrain * 0.34 - metrics.crenationProgress * 0.16,
      0.5,
      1.06,
    ),
    "--plant-protoplast-scale": clamp(0.54 + state.volume * 0.45, 0.61, 1),
    "--plant-pressure": clamp(metrics.plantPressure / 230, 0, 1),
    "--flux-strength": metrics.fluxStrength,
    "--hemolysis": metrics.hemolysisProgress,
    "--leak": metrics.membraneLeak,
    "--plasmolysis": metrics.plasmolysisProgress,
    "--crenation": metrics.crenationProgress,
    "--inside-density": clamp(metrics.insideOsmolarity / 650, 0.2, 1),
    "--outside-density": clamp(outsideOsmolarity / 650, 0.16, 1),
    "--vacuole-scale": clamp(
      0.68 + (metrics.plantPressure / 230) * 0.3 - metrics.plasmolysisProgress * 0.22,
      0.5,
      1,
    ),
  } as CssVars;

  useEffect(() => {
    if (!isPlaying) {
      lastFrameRef.current = null;
      return;
    }

    let frameId = 0;

    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }

      const deltaSeconds = Math.min((now - lastFrameRef.current) / 1000, 0.08);
      const simulatedDelta = deltaSeconds * speed;
      lastFrameRef.current = now;

      setState((currentState) =>
        advanceState(currentState, cellType, outsideOsmolarity, permeability, simulatedDelta),
      );
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [cellType, isPlaying, outsideOsmolarity, permeability, speed]);

  const resetSimulation = () => {
    setState(createInitialState(cellType));
    setIsPlaying(false);
  };

  const selectCellType = (nextCellType: CellType) => {
    setCellType(nextCellType);
    setState(createInitialState(nextCellType));
    setIsPlaying(false);
  };

  const selectTonicity = (nextTonicity: Tonicity) => {
    setTonicity(nextTonicity);
    setState(createInitialState(cellType));
    setIsPlaying(false);
  };

  return (
    <>
      <Head>
        <title>삼투 시뮬레이터</title>
        <meta
          name="description"
          content="현실적인 조건을 자동 보정해 용혈과 원형질 분리를 보여주는 세포 삼투 시뮬레이터"
        />
      </Head>

      <div className="simulator-shell">
        <aside className="left-rail" aria-label="시뮬레이션 설정">
          <div className="app-title">
            <span>세포 삼투</span>
            <h1>삼투 시뮬레이터</h1>
          </div>

          <section className="control-section">
            <h2>세포 종류</h2>
            <div className="segmented-control">
              {(["animal", "plant"] as CellType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  className={cellType === type ? "active" : ""}
                  onClick={() => selectCellType(type)}
                >
                  {cellLabels[type]}
                </button>
              ))}
            </div>
          </section>

          <section className="control-section">
            <h2>용액 상태</h2>
            <div className="solution-list">
              {(["hypotonic", "isotonic", "hypertonic"] as Tonicity[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={tonicity === key ? "solution-option active" : "solution-option"}
                  onClick={() => selectTonicity(key)}
                >
                  <span>{osmoticProfiles[cellType][key].label}</span>
                  <small>{osmoticProfiles[cellType][key].summary}</small>
                </button>
              ))}
            </div>
          </section>

          <section className="control-section">
            <div className="range-label">
              <h2>진행 속도</h2>
              <strong>{speed.toFixed(1)}x</strong>
            </div>
            <input
              type="range"
              min="0.4"
              max="2.2"
              step="0.1"
              value={speed}
              onChange={(event) => setSpeed(Number(event.target.value))}
              aria-label="진행 속도"
            />
          </section>
        </aside>

        <main className="simulation-area">
          <header className="simulation-header">
            <div>
              <p>{cellModelLabels[cellType]}</p>
              <h2>
                {cellLabels[cellType]}가 {selectedPreset.label}에 들어갔을 때
              </h2>
            </div>
            <div className={`flux-pill ${metrics.direction}`}>
              <WaterIcon />
              <span>{directionLabel}</span>
            </div>
          </header>

          <section
            className={`osmosis-stage ${cellType} ${tonicity} ${phenomenon.phase} ${flowClass} ${
              isPlaying ? "running" : "paused"
            }`}
            style={stageStyle}
            aria-label="삼투 시뮬레이션 화면"
          >
            <div className="bath-label left">
              바깥 <strong>{selectedPreset.bathLabel}</strong>
            </div>
            <div className="bath-label right">
              세포 안 <strong>{insideStateLabel}</strong>
            </div>

            <div className="solute-layer" aria-hidden="true">
              {soluteParticles.map((particle, index) => (
                <span
                  key={index}
                  className={index < soluteCount ? "solute visible" : "solute"}
                  style={
                    {
                      left: particle.left,
                      top: particle.top,
                      width: particle.size,
                      height: particle.size,
                    } as CssVars
                  }
                />
              ))}
            </div>

            <div className="water-layer" aria-hidden="true">
              {waterParticles.map((particle, index) => (
                <span
                  key={index}
                  className={`water-particle ${metrics.direction}`}
                  style={
                    {
                      left: particle.left,
                      top: particle.top,
                      width: particle.size,
                      height: particle.size,
                      animationDelay: particle.delay,
                      animationDuration: particle.duration,
                      animationPlayState: isPlaying ? "running" : "paused",
                    } as CssVars
                  }
                />
              ))}
            </div>

            {cellType === "animal" && (
              <div className="hemoglobin-cloud" aria-hidden="true">
                {hemoglobinParticles.map((particle, index) => (
                  <span
                    key={index}
                    className="heme-particle"
                    style={
                      {
                        left: particle.left,
                        top: particle.top,
                        width: particle.size,
                        height: particle.size,
                        animationDelay: particle.delay,
                        animationDuration: particle.duration,
                        animationPlayState: isPlaying ? "running" : "paused",
                      } as CssVars
                    }
                  />
                ))}
              </div>
            )}

            <div className="flux-guide" aria-hidden="true">
              <span />
            </div>

            <div className="cell-wrap">
              {cellType === "animal" ? (
                <div className="animal-cell">
                  <div className="red-cell-dimple" />
                  <div className="cell-interior-solutes">
                    {intracellularSolutes.map((particle, index) => (
                      <span
                        key={index}
                        className={index < insideSoluteCount ? "inside-solute visible" : "inside-solute"}
                        style={
                          {
                            left: particle.left,
                            top: particle.top,
                            width: particle.size,
                            height: particle.size,
                          } as CssVars
                        }
                      />
                    ))}
                  </div>
                  <span className="membrane-pore one" />
                  <span className="membrane-pore two" />
                  <span className="membrane-pore three" />
                  <span className="membrane-tear one" />
                  <span className="membrane-tear two" />
                  <span className="membrane-tear three" />
                </div>
              ) : (
                <div className="plant-cell">
                  <div className="cell-wall" />
                  <div className="plasmolysis-gap" />
                  <span className="wall-strand top" />
                  <span className="wall-strand right" />
                  <span className="wall-strand bottom" />
                  <span className="wall-strand left" />
                  <div className="plant-protoplast">
                    <div className="cell-interior-solutes">
                      {intracellularSolutes.map((particle, index) => (
                        <span
                          key={index}
                          className={index < insideSoluteCount ? "inside-solute visible" : "inside-solute"}
                          style={
                            {
                              left: particle.left,
                              top: particle.top,
                              width: particle.size,
                              height: particle.size,
                            } as CssVars
                          }
                        />
                      ))}
                    </div>
                    <div className="vacuole" />
                    <div className="nucleus" />
                    <div className="chloroplast one" />
                    <div className="chloroplast two" />
                    <div className="chloroplast three" />
                    <div className="chloroplast four" />
                  </div>
                </div>
              )}
            </div>
          </section>
        </main>

        <aside className="right-rail" aria-label="재생과 상태">
          <section className="playback-panel">
            <h2>재생</h2>
            <div className="playback-actions">
              <button
                type="button"
                className="primary-action"
                onClick={() => setIsPlaying((playing) => !playing)}
                aria-label={isPlaying ? "정지" : "실행"}
              >
                {isPlaying ? <PauseIcon /> : <PlayIcon />}
                <span>{isPlaying ? "정지" : "실행"}</span>
              </button>
              <button type="button" className="icon-action" onClick={resetSimulation} aria-label="초기화">
                <ResetIcon />
              </button>
            </div>

            <div className="timeline" aria-label="평형 접근도">
              <div style={{ width: `${Math.round(trajectoryProgress * 100)}%` }} />
            </div>
            <div className="timeline-meta">
              <span>{Math.floor(state.elapsed)}s</span>
              <span>{trajectoryLabel}</span>
            </div>
          </section>

          <section className="status-panel">
            <h2>현재 상태</h2>
            <dl>
              <div>
                <dt>세포 부피</dt>
                <dd>{formatPercent(state.volume)}</dd>
              </div>
              <div>
                <dt>예상 결과</dt>
                <dd>{predictedEndpoint.label}</dd>
              </div>
              <div>
                <dt>외부 환경</dt>
                <dd>{selectedPreset.context}</dd>
              </div>
              <div>
                <dt>세포 안 상태</dt>
                <dd>{insideStateLabel}</dd>
              </div>
              <div>
                <dt>물 이동</dt>
                <dd>{directionLabel}</dd>
              </div>
              <div>
                <dt>변화 속도</dt>
                <dd>{fluxSpeedLabel}</dd>
              </div>
              <div>
                <dt>{stressLabel}</dt>
                <dd>{formatPercent(stressValue)}</dd>
              </div>
            </dl>
          </section>

          <section className="reading-panel">
            <div className="reading-heading">
              <h2>{phenomenon.title}</h2>
              <strong>{formatPercent(phenomenon.meter)}</strong>
            </div>
            <div className="reaction-meter" aria-label={`${phenomenon.title} 진행도`}>
              <div style={{ width: `${Math.round(phenomenon.meter * 100)}%` }} />
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}

export default Home;
