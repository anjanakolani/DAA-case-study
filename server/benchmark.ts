import os from 'node:os';
import {
  BenchmarkAlgoMetrics,
  BenchmarkDatasetId,
  BenchmarkEnvironment,
  BenchmarkExperimentARow,
  BenchmarkExperimentBRow,
  BenchmarkReport,
  Board,
  ExhaustiveMode,
  ScoringConfig,
} from '../shared/types.ts';
import { solveBacktracking, solveBacktrackingOptimal } from './backtracking.ts';
import { countRemainingTiles, hasIsolatedColour } from './board.ts';
import { solveBranchAndBound } from './branchBound.ts';
import { solveExhaustive } from './exhaustiveSolver.ts';
import { findValidGroups } from './groupDetection.ts';
import { PRESET_PUZZLES } from './presets.ts';

export interface BenchmarkBoardSpec {
  id: string;
  name: string;
  rows: number;
  cols: number;
  numColours: number;
  seed: number | null;
  board: Board;
}

export interface BenchmarkOptions {
  datasetId?: BenchmarkDatasetId;
  runsPerBoard?: number;
  scoring?: ScoringConfig;
  btNodeLimit?: number;
  btOptNodeLimit?: number;
  bbNodeLimit?: number;
  exhaustiveMaxCells?: number;
  exhaustiveMaxNodes?: number;
  exhaustiveMaxPaths?: number;
  exhaustiveMaxTimeMs?: number;
  exhaustiveMode?: ExhaustiveMode;
}

const DEFAULT_SEED_BASE = 20270101;

/**
 * Deterministic PRNG (Mulberry32) so every generated benchmark board is 100% reproducible.
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateSeededBoard(
  rows: number,
  cols: number,
  numColours: number,
  seed: number
): Board {
  const rng = createSeededRng(seed);
  for (let attempt = 0; attempt < 30; attempt++) {
    const grid: Board = Array.from({ length: rows }, () => Array<number>(cols).fill(1));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const neighbors: number[] = [];
        if (r > 0) neighbors.push(grid[r - 1][c]);
        if (c > 0) neighbors.push(grid[r][c - 1]);
        if (neighbors.length > 0 && rng() < 0.42) {
          grid[r][c] = neighbors[Math.floor(rng() * neighbors.length)];
        } else {
          grid[r][c] = Math.floor(rng() * numColours) + 1;
        }
      }
    }
    if (!hasIsolatedColour(grid) && findValidGroups(grid).length >= 1) {
      return grid;
    }
  }
  const fallback: Board = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => ((Math.floor(c / 2) + r) % numColours) + 1)
  );
  if (findValidGroups(fallback).length === 0) fallback[0][1] = fallback[0][0];
  return fallback;
}

export function getBenchmarkDataset(datasetId: BenchmarkDatasetId): {
  name: string;
  description: string;
  boards: BenchmarkBoardSpec[];
} {
  if (datasetId === 'curated-presets') {
    const selectedIds = [
      'tree-study-3x3',
      'no-valid-moves-3x3',
      'unclearable-with-moves-3x3',
      'multi-score-4x4',
      'dead-end-trap-4x4',
      'clearable-5x4',
    ];
    return {
      name: 'Curated Preset Suite',
      description:
        'Six demonstration presets spanning 3×3 to 4×5 boards, including unclearable traps, dead-end recovery, and multi-score puzzles.',
      boards: PRESET_PUZZLES.filter((p) => selectedIds.includes(p.id)).map((p) => ({
        id: p.id,
        name: p.name,
        rows: p.rows,
        cols: p.cols,
        numColours: p.numColours,
        seed: null,
        board: p.board.map((r) => r.slice()),
      })),
    };
  }

  if (datasetId === 'scaling-seeded') {
    const specs: { id: string; name: string; r: number; c: number; k: number; seed: number }[] = [
      { id: 'seed-2x2-c2', name: 'Seeded 2×2 (2 col)', r: 2, c: 2, k: 2, seed: DEFAULT_SEED_BASE + 1 },
      { id: 'seed-2x3-c2', name: 'Seeded 2×3 (2 col)', r: 2, c: 3, k: 2, seed: DEFAULT_SEED_BASE + 2 },
      { id: 'seed-3x3-c2', name: 'Seeded 3×3 (2 col)', r: 3, c: 3, k: 2, seed: DEFAULT_SEED_BASE + 3 },
      { id: 'seed-3x3-c3', name: 'Seeded 3×3 (3 col)', r: 3, c: 3, k: 3, seed: DEFAULT_SEED_BASE + 4 },
      { id: 'seed-3x4-c3', name: 'Seeded 3×4 (3 col)', r: 3, c: 4, k: 3, seed: DEFAULT_SEED_BASE + 5 },
      { id: 'seed-4x4-c3', name: 'Seeded 4×4 (3 col)', r: 4, c: 4, k: 3, seed: DEFAULT_SEED_BASE + 6 },
    ];
    return {
      name: 'Scaling Suite (Seeded)',
      description:
        'Reproducible seeded boards from 2×2 (4 tiles) up to 4×4 (16 tiles) illustrating search-space growth and limit behavior.',
      boards: specs.map((s) => ({
        id: s.id,
        name: s.name,
        rows: s.r,
        cols: s.c,
        numColours: s.k,
        seed: s.seed,
        board: generateSeededBoard(s.r, s.c, s.k, s.seed),
      })),
    };
  }

  // Default: 'small-exact' — guaranteed complete across all 4 algorithms for exact oracle verification
  const boards: BenchmarkBoardSpec[] = [
    {
      id: 'exact-2x2',
      name: '2×2 Paired Clear',
      rows: 2,
      cols: 2,
      numColours: 2,
      seed: null,
      board: [
        [1, 1],
        [2, 2],
      ],
    },
    {
      id: 'exact-2x3',
      name: '2×3 Split Merge',
      rows: 2,
      cols: 3,
      numColours: 2,
      seed: null,
      board: [
        [1, 2, 1],
        [1, 2, 1],
      ],
    },
    {
      id: 'exact-3x2',
      name: '3×2 Stacked Pairs',
      rows: 3,
      cols: 2,
      numColours: 2,
      seed: null,
      board: [
        [1, 2],
        [2, 2],
        [1, 1],
      ],
    },
    {
      id: 'exact-3x3-multi',
      name: '3×3 Multi-Score',
      rows: 3,
      cols: 3,
      numColours: 2,
      seed: null,
      board: [
        [1, 2, 1],
        [1, 2, 1],
        [1, 2, 1],
      ],
    },
    {
      id: 'exact-3x3-unclear',
      name: '3×3 Unclearable',
      rows: 3,
      cols: 3,
      numColours: 3,
      seed: null,
      board: [
        [1, 1, 2],
        [2, 3, 2],
        [3, 1, 3],
      ],
    },
    {
      id: 'exact-3x3-tree',
      name: '3×3 Tree Study',
      rows: 3,
      cols: 3,
      numColours: 2,
      seed: null,
      board: [
        [1, 2, 1],
        [1, 1, 2],
        [2, 2, 1],
      ],
    },
  ];
  return {
    name: 'Small Exact Suite (2×2–3×3)',
    description:
      'Small deterministic boards where every algorithm completes without hitting node or time limits, enabling exact oracle comparison.',
    boards,
  };
}

function captureBenchmarkEnvironment(): BenchmarkEnvironment {
  let platform = 'Not available';
  let osRelease = 'Not available';
  let arch = 'Not available';
  let nodeVersion = 'Not available';
  let cpuModel = 'Not available';
  let cpuCores: number | null = null;

  try {
    platform = os.platform() || 'Not available';
    osRelease = os.release() || 'Not available';
    arch = os.arch() || 'Not available';
    nodeVersion = process.version || 'Not available';
    const cpus = os.cpus();
    if (Array.isArray(cpus) && cpus.length > 0) {
      cpuModel = cpus[0].model?.trim() || 'Not available';
      cpuCores = cpus.length;
    }
  } catch {
    // Keep 'Not available' fallbacks when host inspection is restricted
  }

  return {
    platform,
    osRelease,
    arch,
    nodeVersion,
    cpuModel,
    cpuCores,
    runtimeContext: 'Node.js server',
    note: 'Execution times depend on hardware, OS scheduling, CPU load, and runtime conditions.',
  };
}

function summarizeTimes(times: number[]): {
  avgTimeMs: number;
  minTimeMs: number;
  maxTimeMs: number;
  stdDevTimeMs: number;
} {
  const n = times.length;
  const mean = times.reduce((a, b) => a + b, 0) / n;
  const min = Math.min(...times);
  const max = Math.max(...times);
  const variance =
    n > 1 ? times.reduce((acc, t) => acc + (t - mean) * (t - mean), 0) / (n - 1) : 0;
  return {
    avgTimeMs: Number(mean.toFixed(4)),
    minTimeMs: Number(min.toFixed(4)),
    maxTimeMs: Number(max.toFixed(4)),
    stdDevTimeMs: Number(Math.sqrt(variance).toFixed(4)),
  };
}

/**
 * Executes real, reproducible multi-run benchmarks separating:
 *   Experiment A — Ordinary Backtracking vs Exhaustive Search (feasibility objective)
 *   Experiment B — Optimization Backtracking vs Branch & Bound (maximum-score objective)
 *
 * Every algorithm executes >= 5 times per board on identical input matrices.
 * Never fabricates measurements and honestly reports any limit_reached / incomplete status.
 */
export function runBenchmark(options: BenchmarkOptions = {}): BenchmarkReport {
  const datasetId: BenchmarkDatasetId = options.datasetId ?? 'small-exact';
  const runsPerBoard = Math.max(5, Math.min(20, Math.floor(options.runsPerBoard ?? 5)));
  const scoring: ScoringConfig = {
    groupFormula: 'standard',
    completionBonus: Math.max(0, Math.min(10000, Math.floor(options.scoring?.completionBonus ?? 0))),
  };
  const btNodeLimit = Math.max(100, Math.min(50000, options.btNodeLimit ?? 10000));
  const btOptNodeLimit = Math.max(100, Math.min(100000, options.btOptNodeLimit ?? 25000));
  const bbNodeLimit = Math.max(100, Math.min(50000, options.bbNodeLimit ?? 15000));
  const exhaustiveMaxCells = Math.max(4, Math.min(20, options.exhaustiveMaxCells ?? 16));
  const exhaustiveMaxNodes = Math.max(100, Math.min(200000, options.exhaustiveMaxNodes ?? 40000));
  const exhaustiveMaxPaths = Math.max(100, Math.min(200000, options.exhaustiveMaxPaths ?? 25000));
  const exhaustiveMaxTimeMs = Math.max(50, Math.min(3000, options.exhaustiveMaxTimeMs ?? 500));
  const exhaustiveMode: ExhaustiveMode = options.exhaustiveMode ?? 'full-feasibility';

  const dataset = getBenchmarkDataset(datasetId);
  const expARows: BenchmarkExperimentARow[] = [];
  const expBRows: BenchmarkExperimentBRow[] = [];

  for (const spec of dataset.boards) {
    const totalTiles = countRemainingTiles(spec.board);

    // ---- EXPERIMENT A: Feasibility (Can the board be completely cleared?) ----
    const btTimes: number[] = [];
    let lastBT = solveBacktracking(spec.id, spec.name, spec.board, scoring, {
      nodeLimit: btNodeLimit,
      maxEvents: 100,
      maxTreeNodes: 50,
      groupOrder: 'row-major',
    });
    for (let r = 0; r < runsPerBoard; r++) {
      lastBT = solveBacktracking(spec.id, spec.name, spec.board, scoring, {
        nodeLimit: btNodeLimit,
        maxEvents: 100,
        maxTreeNodes: 50,
        groupOrder: 'row-major',
      });
      btTimes.push(lastBT.stats.executionTimeMs);
    }

    const exTimes: number[] = [];
    let lastEx = solveExhaustive(spec.board, scoring, {
      maxCells: exhaustiveMaxCells,
      maxNodes: exhaustiveMaxNodes,
      maxTerminalPaths: exhaustiveMaxPaths,
      maxTimeMs: exhaustiveMaxTimeMs,
      mode: exhaustiveMode,
    });
    for (let r = 0; r < runsPerBoard; r++) {
      lastEx = solveExhaustive(spec.board, scoring, {
        maxCells: exhaustiveMaxCells,
        maxNodes: exhaustiveMaxNodes,
        maxTerminalPaths: exhaustiveMaxPaths,
        maxTimeMs: exhaustiveMaxTimeMs,
        mode: exhaustiveMode,
      });
      exTimes.push(lastEx.executionTimeMs);
    }

    const btMetrics: BenchmarkAlgoMetrics = {
      ...summarizeTimes(btTimes),
      runs: runsPerBoard,
      nodesVisited: lastBT.stats.nodesExplored,
      nodesExpanded: Math.max(0, lastBT.stats.nodesExplored - lastBT.stats.deadEnds),
      nodesPruned: 0,
      deadEnds: lastBT.stats.deadEnds,
      duplicateStatesSkipped: lastBT.stats.duplicateStatesSkipped,
      maxDepth: lastBT.stats.maxDepth,
      finalScore: null, // Experiment A is strictly scoring-independent feasibility
      cleared: lastBT.cleared,
      completed: lastBT.searchStatus === 'completed',
      searchStatus: lastBT.searchStatus,
      limitReached: lastBT.stats.limitReached,
      incompleteReason: lastBT.stats.limitReached ? 'node_limit' : undefined,
    };

    const exMetrics: BenchmarkAlgoMetrics = {
      ...summarizeTimes(exTimes),
      runs: runsPerBoard,
      nodesVisited: lastEx.nodesVisited,
      nodesExpanded: Math.max(0, lastEx.nodesVisited - lastEx.terminalPathsChecked),
      nodesPruned: 0,
      deadEnds: lastEx.deadEnds,
      terminalPathsChecked: lastEx.terminalPathsChecked,
      maxDepth: lastEx.maxDepth,
      finalScore: null, // Experiment A is strictly scoring-independent feasibility
      cleared: lastEx.canClear,
      completed: lastEx.complete,
      searchStatus: lastEx.searchStatus,
      limitReached: !lastEx.complete,
      incompleteReason: lastEx.incompleteReason,
    };

    const agreement =
      btMetrics.completed && exMetrics.completed ? btMetrics.cleared === exMetrics.cleared : null;

    expARows.push({
      boardId: spec.id,
      boardName: spec.name,
      rows: spec.rows,
      cols: spec.cols,
      totalTiles,
      numColours: spec.numColours,
      seed: spec.seed,
      ordinaryBacktracking: btMetrics,
      exhaustiveSearch: exMetrics,
      agreement,
    });

    // ---- EXPERIMENT B: Optimization (Maximum terminal score) ----
    const btOptTimes: number[] = [];
    let lastBTOpt = solveBacktrackingOptimal(spec.id, spec.name, spec.board, scoring, {
      nodeLimit: btOptNodeLimit,
      groupOrder: 'row-major',
    });
    for (let r = 0; r < runsPerBoard; r++) {
      lastBTOpt = solveBacktrackingOptimal(spec.id, spec.name, spec.board, scoring, {
        nodeLimit: btOptNodeLimit,
        groupOrder: 'row-major',
      });
      btOptTimes.push(lastBTOpt.stats.executionTimeMs);
    }

    const bbTimes: number[] = [];
    let lastBB = solveBranchAndBound(spec.id, spec.name, spec.board, scoring, {
      nodeLimit: bbNodeLimit,
      maxEvents: 100,
      maxTreeNodes: 50,
      strategy: 'best-first',
    });
    for (let r = 0; r < runsPerBoard; r++) {
      lastBB = solveBranchAndBound(spec.id, spec.name, spec.board, scoring, {
        nodeLimit: bbNodeLimit,
        maxEvents: 100,
        maxTreeNodes: 50,
        strategy: 'best-first',
      });
      bbTimes.push(lastBB.stats.executionTimeMs);
    }

    const btOptMetrics: BenchmarkAlgoMetrics = {
      ...summarizeTimes(btOptTimes),
      runs: runsPerBoard,
      nodesVisited: lastBTOpt.stats.nodesExplored,
      nodesExpanded: Math.max(
        0,
        lastBTOpt.stats.nodesExplored - lastBTOpt.stats.terminalStatesEvaluated
      ),
      nodesPruned: 0,
      deadEnds: lastBTOpt.stats.deadEnds,
      maxDepth: lastBTOpt.stats.maxDepth,
      finalScore: lastBTOpt.finalScore,
      cleared: lastBTOpt.cleared,
      completed: lastBTOpt.searchStatus === 'completed',
      optimalityGuaranteed: lastBTOpt.optimalityGuaranteed,
      limitReached: lastBTOpt.limitReached,
      incompleteReason: lastBTOpt.limitReached ? 'node_limit' : undefined,
    };

    const bbMetrics: BenchmarkAlgoMetrics = {
      ...summarizeTimes(bbTimes),
      runs: runsPerBoard,
      nodesVisited: lastBB.stats.nodesExplored,
      nodesExpanded: lastBB.stats.nodesExpanded,
      nodesPruned: lastBB.stats.nodesPruned,
      deadEnds: 0,
      maxDepth: lastBB.stats.maxDepth,
      finalScore: lastBB.finalScore,
      cleared: lastBB.cleared,
      completed: lastBB.searchStatus === 'completed',
      optimalityGuaranteed: lastBB.optimalityGuaranteed,
      limitReached: lastBB.limitReached,
      incompleteReason: lastBB.limitReached ? 'node_limit' : undefined,
    };

    const scoresMatch =
      btOptMetrics.completed && bbMetrics.completed
        ? btOptMetrics.finalScore === bbMetrics.finalScore
        : null;

    expBRows.push({
      boardId: spec.id,
      boardName: spec.name,
      rows: spec.rows,
      cols: spec.cols,
      totalTiles,
      numColours: spec.numColours,
      seed: spec.seed,
      scoring: { ...scoring },
      optimizationBacktracking: btOptMetrics,
      branchAndBound: bbMetrics,
      scoresMatch,
    });
  }

  return {
    datasetId,
    datasetName: dataset.name,
    datasetDescription: dataset.description,
    generatedAt: new Date().toISOString(),
    runsPerBoard,
    scoring,
    seedBase: DEFAULT_SEED_BASE,
    environment: captureBenchmarkEnvironment(),
    limits: {
      btNodeLimit,
      btOptNodeLimit,
      bbNodeLimit,
      exhaustiveMaxCells,
      exhaustiveMaxNodes,
      exhaustiveMaxPaths,
      exhaustiveMaxTimeMs,
    },
    experimentA: {
      title: 'Experiment A — Ordinary Backtracking (Memoized) vs Exhaustive Feasibility',
      objective: 'Board-clearing feasibility (Can this board be completely cleared?)',
      exhaustiveMode,
      rows: expARows,
    },
    experimentB: {
      title: 'Experiment B — Optimization Backtracking vs Branch & Bound',
      objective: 'Maximum terminal score (with identical scoring formula and completion bonus)',
      rows: expBRows,
    },
  };
}

function escapeCsv(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function benchmarkToCsv(report: BenchmarkReport): string {
  const header = [
    'experiment',
    'objective',
    'dataset',
    'board_id',
    'board_name',
    'rows',
    'cols',
    'total_tiles',
    'colours',
    'seed',
    'completion_bonus',
    'algorithm',
    'runs',
    'avg_time_ms',
    'min_time_ms',
    'max_time_ms',
    'nodes_visited',
    'nodes_expanded',
    'nodes_pruned',
    'dead_ends',
    'max_depth',
    'final_score',
    'cleared',
    'completed',
    'optimality_guaranteed',
    'incomplete_reason',
    'terminal_paths_checked',
    'duplicate_states_skipped',
    'search_status',
    'std_dev_time_ms',
  ].join(',');

  const lines: string[] = [header];

  const pushRow = (
    experiment: string,
    objective: string,
    rowMeta: {
      boardId: string;
      boardName: string;
      rows: number;
      cols: number;
      totalTiles: number;
      numColours: number;
      seed: number | null;
    },
    algorithm: string,
    m: BenchmarkAlgoMetrics
  ) => {
    lines.push(
      [
        experiment,
        objective,
        report.datasetId,
        rowMeta.boardId,
        rowMeta.boardName,
        rowMeta.rows,
        rowMeta.cols,
        rowMeta.totalTiles,
        rowMeta.numColours,
        rowMeta.seed,
        report.scoring.completionBonus,
        algorithm,
        m.runs,
        m.avgTimeMs,
        m.minTimeMs,
        m.maxTimeMs,
        m.nodesVisited,
        m.nodesExpanded,
        m.nodesPruned,
        m.deadEnds,
        m.maxDepth,
        m.finalScore,
        m.cleared,
        m.completed,
        m.optimalityGuaranteed ?? '',
        m.incompleteReason ?? '',
        m.terminalPathsChecked ?? '',
        m.duplicateStatesSkipped ?? '',
        m.searchStatus ?? (m.completed ? 'completed' : m.incompleteReason ?? 'limit_reached'),
        m.stdDevTimeMs ?? '',
      ]
        .map(escapeCsv)
        .join(',')
    );
  };

  for (const row of report.experimentA.rows) {
    pushRow('A', report.experimentA.objective, row, 'ordinary-backtracking', row.ordinaryBacktracking);
    pushRow('A', report.experimentA.objective, row, `exhaustive-${report.experimentA.exhaustiveMode}`, row.exhaustiveSearch);
  }
  for (const row of report.experimentB.rows) {
    pushRow('B', report.experimentB.objective, row, 'backtracking-optimal', row.optimizationBacktracking);
    pushRow('B', report.experimentB.objective, row, 'branch-bound-best-first', row.branchAndBound);
  }

  return lines.join('\n') + '\n';
}

export function benchmarkToJson(report: BenchmarkReport): string {
  return JSON.stringify(report, null, 2);
}
