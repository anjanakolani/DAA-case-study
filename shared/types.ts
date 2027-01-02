export type Coordinate = [number, number]; // [row, col]
export type Board = number[][]; // 0 = empty, 1..K = colour ID

export interface ScoringConfig {
  /** Standard Same Game formula is (n - 2)^2 where n >= 2 */
  groupFormula: 'standard';
  /** Optional bonus awarded only if the board is completely cleared */
  completionBonus: number;
}

export interface TileGroup {
  id: number;
  colour: number;
  cells: Coordinate[];
  size: number;
  score: number;
}

export interface MoveRecord {
  moveNumber: number;
  colour: number;
  cells: Coordinate[];
  size: number;
  moveScore: number;
  totalScoreAfter: number;
  boardAfter: Board;
}

export interface PresetPuzzle {
  id: string;
  name: string;
  category: string;
  description: string;
  rows: number;
  cols: number;
  numColours: number;
  board: Board;
  expectedNote: string;
}

export interface PuzzlePayload {
  id: string;
  name: string;
  rows: number;
  cols: number;
  numColours: number;
  board: Board;
  scoring: ScoringConfig;
  updatedAt: string;
}

export type BTNodeStatus =
  | 'unvisited'
  | 'exploring'
  | 'solution'
  | 'dead_end'
  | 'backtracked';

export type BBNodeStatus =
  | 'unvisited'
  | 'exploring'
  | 'promising'
  | 'pruned'
  | 'optimal'
  | 'terminal';

export interface StateTreeNode {
  id: number;
  parentId: number | null;
  childrenIds: number[];
  depth: number;
  moveNumber: number;
  board: Board;
  remainingTiles: number;
  selectedColour: number | null;
  selectedCells: Coordinate[];
  groupSize: number;
  moveScore: number;
  currentScore: number;
  upperBound: number | null;
  upperBoundBreakdown?: Record<number, { count: number; maxGroupScore: number }>;
  bonusUpperBound?: number;
  estimatedTotal: number | null;
  bestScoreAtVisit: number | null;
  status: BTNodeStatus | BBNodeStatus;
  prunedReason?: string;
  isOnBestPath: boolean;
  isTerminal: boolean;
  isCleared: boolean;
}

export type TraceEventType =
  | 'start'
  | 'search_groups'
  | 'group_found'
  | 'select_move'
  | 'remove_group'
  | 'board_updated'
  | 'recurse'
  | 'dead_end'
  | 'backtrack'
  | 'try_alternative'
  | 'duplicate_skipped'
  | 'solution_found'
  | 'no_solution'
  | 'explore_node'
  | 'calc_bound'
  | 'promising'
  | 'prune'
  | 'new_best'
  | 'terminal_node'
  | 'search_complete'
  | 'limit_reached';

export interface UpperBoundBreakdownEntry {
  count: number;
  maxGroupScore: number;
}

export interface TraceEvent {
  stepIndex: number;
  type: TraceEventType;
  nodeId: number;
  parentId: number | null;
  depth: number;
  message: string;
  board: Board;
  highlightCells: Coordinate[];
  highlightColour: number | null;
  removedCount: number;
  moveScore: number;
  currentScore: number;
  upperBound: number | null;
  upperBoundBreakdown?: Record<number, UpperBoundBreakdownEntry>;
  bonusUpperBound?: number;
  estimatedTotal: number | null;
  bestScore: number;
  hasIncumbent?: boolean;
  frontierSize?: number;
  nodesExplored: number;
  nodesExpanded?: number;
  nodesPruned: number;
  duplicateStatesSkipped?: number;
  validGroupsCount: number;
  deadEnds: number;
  backtracks: number;
  prunedReason?: string;
  nodeStatusUpdate?: { nodeId: number; status: BTNodeStatus | BBNodeStatus }[];
}

export interface BacktrackingResult {
  algorithm: 'backtracking';
  puzzleId: string;
  puzzleName: string;
  initialBoard: Board;
  scoring: ScoringConfig;
  solved: boolean;
  cleared: boolean;
  searchStatus: 'completed' | 'limit_reached';
  finalBoard: Board;
  finalScore: number;
  movesCount: number;
  moveSequence: MoveRecord[];
  stats: {
    nodesExplored: number;
    maxDepth: number;
    validGroupsIdentified: number;
    deadEnds: number;
    backtracks: number;
    duplicateStatesSkipped: number;
    executionTimeMs: number;
    treeNodeCount: number;
    limitReached: boolean;
    nodeLimit: number;
  };
  events: TraceEvent[];
  eventsTruncated: boolean;
  tree: {
    nodes: StateTreeNode[];
    rootId: number;
    bestPathNodeIds: number[];
    truncated: boolean;
  };
  groupOrder: 'row-major' | 'largest-first';
}

export interface BranchBoundResult {
  algorithm: 'branch-bound';
  puzzleId: string;
  puzzleName: string;
  initialBoard: Board;
  scoring: ScoringConfig;
  solved: boolean;
  cleared: boolean;
  optimalityGuaranteed: boolean;
  limitReached: boolean;
  searchStatus: 'completed' | 'limit_reached';
  finalBoard: Board;
  finalScore: number;
  movesCount: number;
  moveSequence: MoveRecord[];
  stats: {
    nodesExplored: number;
    nodesExpanded: number;
    nodesPruned: number;
    duplicateStatesSkipped: number;
    maxDepth: number;
    terminalStatesEvaluated: number;
    bestUpdates: number;
    frontierPeakSize: number;
    statesCached: number;
    executionTimeMs: number;
    treeNodeCount: number;
    nodeLimit: number;
    initialUpperBound: number;
    pruningRatePct: number;
  };
  events: TraceEvent[];
  eventsTruncated: boolean;
  tree: {
    nodes: StateTreeNode[];
    rootId: number;
    bestPathNodeIds: number[];
    truncated: boolean;
  };
  strategy: 'best-first' | 'dfs-ordered';
}

export interface TestCaseResult {
  id: string;
  name: string;
  category: string;
  description: string;
  initialBoard: Board;
  rows: number;
  cols: number;
  numColours: number;
  scoring: ScoringConfig;
  backtracking: {
    cleared: boolean;
    score: number;
    moves: number;
    nodesExplored: number;
    deadEnds: number;
    backtracks: number;
    timeMs: number;
    validMovesVerified: boolean;
    passed: boolean;
    note: string;
  };
  branchBound: {
    cleared: boolean;
    score: number;
    moves: number;
    nodesExplored: number;
    nodesPruned: number;
    timeMs: number;
    optimalityGuaranteed: boolean;
    scoreAtLeastBT: boolean;
    validMovesVerified: boolean;
    passed: boolean;
    note: string;
  };
}

export interface BacktrackingOptimalResult {
  algorithm: 'backtracking-optimal';
  puzzleId: string;
  puzzleName: string;
  initialBoard: Board;
  scoring: ScoringConfig;
  solved: boolean;
  cleared: boolean;
  optimalityGuaranteed: boolean;
  limitReached: boolean;
  searchStatus: 'completed' | 'limit_reached';
  finalBoard: Board;
  finalScore: number;
  movesCount: number;
  moveSequence: MoveRecord[];
  stats: {
    nodesExplored: number;
    deadEnds: number;
    terminalStatesEvaluated: number;
    bestUpdates: number;
    maxDepth: number;
    executionTimeMs: number;
    nodeLimit: number;
    limitReached: boolean;
  };
  groupOrder: 'row-major' | 'largest-first';
}

export type ExhaustiveMode = 'full' | 'feasibility' | 'full-feasibility';

export type ExhaustiveSearchStatus =
  | 'completed'
  | 'size_limit'
  | 'path_limit'
  | 'node_limit'
  | 'time_limit';

export interface ExhaustiveSummary {
  maxScore: number;
  canClear: boolean;
  maxClearScore: number | null;
  nodesVisited: number;
  terminalPathsChecked: number;
  deadEnds: number;
  maxDepth: number;
  executionTimeMs: number;
  complete: boolean;
  searchStatus: ExhaustiveSearchStatus;
  incompleteReason?: 'size_limit' | 'path_limit' | 'node_limit' | 'time_limit';
  mode: ExhaustiveMode;
  distinctTerminalScores: number[];
}

export type BenchmarkDatasetId = 'small-exact' | 'curated-presets' | 'scaling-seeded';

export interface BenchmarkAlgoMetrics {
  avgTimeMs: number;
  minTimeMs: number;
  maxTimeMs: number;
  stdDevTimeMs?: number;
  runs: number;
  nodesVisited: number;
  nodesExpanded: number;
  nodesPruned: number;
  deadEnds: number;
  terminalPathsChecked?: number;
  duplicateStatesSkipped?: number;
  maxDepth: number;
  finalScore: number | null;
  cleared: boolean;
  completed: boolean;
  searchStatus?: string;
  optimalityGuaranteed?: boolean;
  limitReached: boolean;
  incompleteReason?: string;
}

export interface BenchmarkExperimentARow {
  boardId: string;
  boardName: string;
  rows: number;
  cols: number;
  totalTiles: number;
  numColours: number;
  seed: number | null;
  ordinaryBacktracking: BenchmarkAlgoMetrics;
  exhaustiveSearch: BenchmarkAlgoMetrics;
  agreement: boolean | null;
}

export interface BenchmarkExperimentBRow {
  boardId: string;
  boardName: string;
  rows: number;
  cols: number;
  totalTiles: number;
  numColours: number;
  seed: number | null;
  scoring: ScoringConfig;
  optimizationBacktracking: BenchmarkAlgoMetrics;
  branchAndBound: BenchmarkAlgoMetrics;
  scoresMatch: boolean | null;
}

export interface BenchmarkEnvironment {
  platform: string;
  osRelease: string;
  arch: string;
  nodeVersion: string;
  cpuModel: string;
  cpuCores: number | null;
  runtimeContext: string;
  note: string;
}

export interface BenchmarkReport {
  datasetId: BenchmarkDatasetId;
  datasetName: string;
  datasetDescription: string;
  generatedAt: string;
  runsPerBoard: number;
  scoring: ScoringConfig;
  seedBase: number;
  environment?: BenchmarkEnvironment;
  limits: {
    btNodeLimit: number;
    btOptNodeLimit: number;
    bbNodeLimit: number;
    exhaustiveMaxCells: number;
    exhaustiveMaxNodes: number;
    exhaustiveMaxPaths: number;
    exhaustiveMaxTimeMs: number;
  };
  experimentA: {
    title: string;
    objective: string;
    exhaustiveMode: ExhaustiveMode;
    rows: BenchmarkExperimentARow[];
  };
  experimentB: {
    title: string;
    objective: string;
    rows: BenchmarkExperimentBRow[];
  };
}

