import {
  BacktrackingOptimalResult,
  BacktrackingResult,
  BenchmarkDatasetId,
  BenchmarkReport,
  Board,
  BranchBoundResult,
  ExhaustiveMode,
  ExhaustiveSummary,
  PresetPuzzle,
  PuzzlePayload,
  ScoringConfig,
  StateTreeNode,
  TestCaseResult,
  TileGroup,
} from '../../shared/types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: string }).error || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  getPresets: () => requestJson<{ presets: PresetPuzzle[] }>('/api/presets'),

  getPuzzle: () =>
    requestJson<{ puzzle: PuzzlePayload; validGroups: TileGroup[] }>('/api/puzzle'),

  setPresetPuzzle: (presetId: string, scoring?: ScoringConfig) =>
    requestJson<{ puzzle: PuzzlePayload; validGroups: TileGroup[] }>('/api/puzzle', {
      method: 'POST',
      body: JSON.stringify({ presetId, scoring }),
    }),

  savePuzzle: (params: {
    id?: string;
    name?: string;
    board: Board;
    scoring: ScoringConfig;
  }) =>
    requestJson<{ puzzle: PuzzlePayload; validGroups: TileGroup[] }>('/api/puzzle', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  generateRandom: (params: {
    rows: number;
    cols: number;
    numColours: number;
    ensurePlayable?: boolean;
    scoring?: ScoringConfig;
  }) =>
    requestJson<{ puzzle: PuzzlePayload; validGroups: TileGroup[] }>('/api/puzzle/random', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  inspectGroups: (board: Board) =>
    requestJson<{ validGroups: TileGroup[] }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ board }),
    }),

  previewMove: (board: Board, row: number, col: number) =>
    requestJson<{
      group: TileGroup;
      moveScore: number;
      beforeBoard: Board;
      removedBoard: Board;
      settledBoard: Board;
    }>('/api/move/preview', {
      method: 'POST',
      body: JSON.stringify({ board, row, col }),
    }),

  normalizePuzzle: (params: {
    id?: string;
    name?: string;
    board: Board;
    scoring: ScoringConfig;
  }) =>
    requestJson<{ puzzle: PuzzlePayload; validGroups: TileGroup[] }>('/api/puzzle/normalize', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  runBacktracking: (params: {
    id?: string;
    name?: string;
    board?: Board;
    scoring?: ScoringConfig;
    nodeLimit?: number;
    groupOrder?: 'row-major' | 'largest-first';
  }) =>
    requestJson<BacktrackingResult>('/api/backtracking/start', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  runBranchBound: (params: {
    id?: string;
    name?: string;
    board?: Board;
    scoring?: ScoringConfig;
    nodeLimit?: number;
    strategy?: 'best-first' | 'dfs-ordered';
  }) =>
    requestJson<BranchBoundResult>('/api/branch-bound/start', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  getResults: () =>
    requestJson<{
      puzzle: PuzzlePayload;
      backtracking: BacktrackingResult | null;
      branchBound: BranchBoundResult | null;
    }>('/api/results'),

  getStateTree: (algo: 'backtracking' | 'branch-bound') =>
    requestJson<{
      algorithm: string;
      puzzleName: string;
      tree: {
        nodes: StateTreeNode[];
        rootId: number;
        bestPathNodeIds: number[];
        truncated: boolean;
      } | null;
      solved?: boolean;
      optimalityGuaranteed?: boolean;
      finalScore: number | null;
    }>(`/api/state-tree?algo=${encodeURIComponent(algo)}`),

  runTestSuite: (scoring: ScoringConfig) =>
    requestJson<{
      scoring: ScoringConfig;
      totalCases: number;
      passedCount: number;
      results: TestCaseResult[];
    }>('/api/testing/run', {
      method: 'POST',
      body: JSON.stringify({ scoring }),
    }),

  runBacktrackingOptimal: (params: {
    id?: string;
    name?: string;
    board?: Board;
    scoring?: ScoringConfig;
    nodeLimit?: number;
    groupOrder?: 'row-major' | 'largest-first';
  }) =>
    requestJson<BacktrackingOptimalResult>('/api/backtracking/optimal', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  runExhaustive: (params: {
    board?: Board;
    scoring?: ScoringConfig;
    mode?: ExhaustiveMode;
    maxCells?: number;
    maxNodes?: number;
    maxTimeMs?: number;
  }) =>
    requestJson<ExhaustiveSummary>('/api/exhaustive/run', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  runBenchmark: (params: {
    datasetId: BenchmarkDatasetId;
    runsPerBoard: number;
    scoring: ScoringConfig;
    exhaustiveMode: ExhaustiveMode;
  }) =>
    requestJson<BenchmarkReport>('/api/benchmark/run', {
      method: 'POST',
      body: JSON.stringify(params),
    }),
};
