import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  BacktrackingResult,
  BenchmarkDatasetId,
  BenchmarkReport,
  Board,
  BranchBoundResult,
  ExhaustiveMode,
  PuzzlePayload,
  ScoringConfig,
} from './shared/types.ts';
import { solveBacktracking, solveBacktrackingOptimal } from './server/backtracking.ts';
import { benchmarkToCsv, benchmarkToJson, runBenchmark } from './server/benchmark.ts';
import {
  cloneBoard,
  DEFAULT_SCORING,
  generateRandomBoard,
  validateBoard,
} from './server/board.ts';
import { solveBranchAndBound } from './server/branchBound.ts';
import { solveExhaustive } from './server/exhaustiveSolver.ts';
import { findValidGroups } from './server/groupDetection.ts';
import {
  applyGravityAndShift,
  calculateGroupScore,
  removeCellsOnly,
} from './server/moveOperations.ts';
import { PRESET_PUZZLES } from './server/presets.ts';
import { runTestSuite } from './server/testRunner.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProd = process.env.NODE_ENV === 'production';
const PORT = isProd ? Number(process.env.PORT) || 3000 : 3000;

// In-memory active session state (initialised to first preset puzzle)
const initialPreset = PRESET_PUZZLES[0];
let activePuzzle: PuzzlePayload = {
  id: initialPreset.id,
  name: initialPreset.name,
  rows: initialPreset.rows,
  cols: initialPreset.cols,
  numColours: initialPreset.numColours,
  board: cloneBoard(initialPreset.board),
  scoring: { ...DEFAULT_SCORING },
  updatedAt: new Date().toISOString(),
};

let latestBT: BacktrackingResult | null = null;
let latestBB: BranchBoundResult | null = null;
let latestBenchmark: BenchmarkReport | null = null;

function sanitizeScoring(input: unknown, fallback: ScoringConfig): ScoringConfig {
  if (!input || typeof input !== 'object') return { ...fallback };
  const raw = input as Partial<ScoringConfig>;
  const bonus = Number(raw.completionBonus);
  const safeBonus =
    Number.isFinite(bonus) && bonus >= 0 && bonus <= 10000 ? Math.floor(bonus) : fallback.completionBonus;
  return {
    groupFormula: 'standard',
    completionBonus: safeBonus,
  };
}

function resolveBoardFromBody(body: Record<string, unknown>): {
  ok: true;
  board: Board;
  puzzleId: string;
  puzzleName: string;
  rows: number;
  cols: number;
  numColours: number;
  scoring: ScoringConfig;
} | { ok: false; error: string } {
  const scoring = sanitizeScoring(body.scoring, activePuzzle.scoring);

  if (body.board !== undefined) {
    const check = validateBoard(body.board);
    if (!check.valid || !check.normalized) {
      return { ok: false, error: check.error || 'Invalid board array.' };
    }
    const name =
      typeof body.name === 'string' && body.name.trim().length > 0
        ? body.name.trim().slice(0, 60)
        : activePuzzle.name;
    const id =
      typeof body.id === 'string' && body.id.trim().length > 0
        ? body.id.trim().slice(0, 60)
        : activePuzzle.id;
    return {
      ok: true,
      board: check.normalized,
      puzzleId: id,
      puzzleName: name,
      rows: check.rows!,
      cols: check.cols!,
      numColours: check.numColours!,
      scoring,
    };
  }

  return {
    ok: true,
    board: cloneBoard(activePuzzle.board),
    puzzleId: activePuzzle.id,
    puzzleName: activePuzzle.name,
    rows: activePuzzle.rows,
    cols: activePuzzle.cols,
    numColours: activePuzzle.numColours,
    scoring,
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // 1. Presets list
  app.get('/api/presets', (_req: Request, res: Response) => {
    res.json({ presets: PRESET_PUZZLES });
  });

  // 2. Get active puzzle
  app.get('/api/puzzle', (_req: Request, res: Response) => {
    const groups = findValidGroups(activePuzzle.board);
    res.json({ puzzle: activePuzzle, validGroups: groups });
  });

  // 3. Set/update active puzzle (validates 2D grid and clears stale results if changed)
  app.post('/api/puzzle', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (typeof body.presetId === 'string') {
      const preset = PRESET_PUZZLES.find((p) => p.id === body.presetId);
      if (!preset) {
        res.status(404).json({ error: `Preset "${body.presetId}" was not found.` });
        return;
      }
      const scoring = sanitizeScoring(body.scoring, activePuzzle.scoring);
      activePuzzle = {
        id: preset.id,
        name: preset.name,
        rows: preset.rows,
        cols: preset.cols,
        numColours: preset.numColours,
        board: cloneBoard(preset.board),
        scoring,
        updatedAt: new Date().toISOString(),
      };
      latestBT = null;
      latestBB = null;
      res.json({ puzzle: activePuzzle, validGroups: findValidGroups(activePuzzle.board) });
      return;
    }

    const resolved = resolveBoardFromBody(body);
    if (!resolved.ok) {
      res.status(400).json({ error: resolved.error });
      return;
    }

    activePuzzle = {
      id: resolved.puzzleId,
      name: resolved.puzzleName,
      rows: resolved.rows,
      cols: resolved.cols,
      numColours: resolved.numColours,
      board: cloneBoard(resolved.board),
      scoring: resolved.scoring,
      updatedAt: new Date().toISOString(),
    };
    latestBT = null;
    latestBB = null;
    res.json({ puzzle: activePuzzle, validGroups: findValidGroups(activePuzzle.board) });
  });

  // 4. Generate random puzzle
  app.post('/api/puzzle/random', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rows = Number(body.rows ?? activePuzzle.rows);
    const cols = Number(body.cols ?? activePuzzle.cols);
    const numColours = Number(body.numColours ?? activePuzzle.numColours);
    const ensurePlayable = Boolean(body.ensurePlayable ?? true);
    const scoring = sanitizeScoring(body.scoring, activePuzzle.scoring);

    if (!Number.isInteger(rows) || rows < 2 || rows > 8) {
      res.status(400).json({ error: 'Rows must be an integer between 2 and 8.' });
      return;
    }
    if (!Number.isInteger(cols) || cols < 2 || cols > 8) {
      res.status(400).json({ error: 'Columns must be an integer between 2 and 8.' });
      return;
    }
    if (!Number.isInteger(numColours) || numColours < 2 || numColours > 6) {
      res.status(400).json({ error: 'Number of colours must be an integer between 2 and 6.' });
      return;
    }

    const board = generateRandomBoard(rows, cols, numColours, ensurePlayable);
    const distinctColours = validateBoard(board).numColours ?? numColours;
    activePuzzle = {
      id: `random-${Date.now()}`,
      name: `Random ${rows}×${cols} (${distinctColours} colour${distinctColours === 1 ? '' : 's'})`,
      rows,
      cols,
      numColours: distinctColours,
      board,
      scoring,
      updatedAt: new Date().toISOString(),
    };
    latestBT = null;
    latestBB = null;
    res.json({ puzzle: activePuzzle, validGroups: findValidGroups(activePuzzle.board) });
  });

  // 5. Inspect connected groups on any valid board
  app.post('/api/groups', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const resolved = resolveBoardFromBody(body);
    if (!resolved.ok) {
      res.status(400).json({ error: resolved.error });
      return;
    }
    res.json({ validGroups: findValidGroups(resolved.board) });
  });

  // 5b. Preview exact 3-step move transition (selected -> removed -> gravity & column shift)
  app.post('/api/move/preview', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const resolved = resolveBoardFromBody(body);
    if (!resolved.ok) {
      res.status(400).json({ error: resolved.error });
      return;
    }
    const row = Number(body.row);
    const col = Number(body.col);
    const groups = findValidGroups(resolved.board);
    const matched = groups.find((g) => g.cells.some(([r, c]) => r === row && c === col));
    if (!matched) {
      res.status(400).json({ error: 'Selected cell is not part of a valid connected group (size >= 2).' });
      return;
    }
    const removedBoard = removeCellsOnly(resolved.board, matched.cells);
    const settledBoard = applyGravityAndShift(removedBoard);
    res.json({
      group: matched,
      moveScore: calculateGroupScore(matched.size),
      beforeBoard: resolved.board,
      removedBoard,
      settledBoard,
    });
  });

  // 5c. Apply gravity & column shift normalization to a custom board
  app.post('/api/puzzle/normalize', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const resolved = resolveBoardFromBody(body);
    if (!resolved.ok) {
      res.status(400).json({ error: resolved.error });
      return;
    }
    const normalizedBoard = applyGravityAndShift(resolved.board);
    activePuzzle = {
      id: resolved.puzzleId,
      name: resolved.puzzleName,
      rows: resolved.rows,
      cols: resolved.cols,
      numColours: resolved.numColours,
      board: normalizedBoard,
      scoring: resolved.scoring,
      updatedAt: new Date().toISOString(),
    };
    latestBT = null;
    latestBB = null;
    res.json({ puzzle: activePuzzle, validGroups: findValidGroups(activePuzzle.board) });
  });

  // 6. Execute Backtracking solver
  app.post('/api/backtracking/start', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const resolved = resolveBoardFromBody(body);
    if (!resolved.ok) {
      res.status(400).json({ error: resolved.error });
      return;
    }

    const nodeLimit = body.nodeLimit !== undefined ? Number(body.nodeLimit) : undefined;
    const groupOrder = body.groupOrder === 'largest-first' ? 'largest-first' : 'row-major';

    try {
      const result = solveBacktracking(
        resolved.puzzleId,
        resolved.puzzleName,
        resolved.board,
        resolved.scoring,
        { nodeLimit, groupOrder }
      );
      latestBT = result;
      // Keep active puzzle synced to exact board executed
      activePuzzle = {
        id: resolved.puzzleId,
        name: resolved.puzzleName,
        rows: resolved.rows,
        cols: resolved.cols,
        numColours: resolved.numColours,
        board: cloneBoard(resolved.board),
        scoring: resolved.scoring,
        updatedAt: new Date().toISOString(),
      };
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Backtracking execution failed.';
      res.status(500).json({ error: message });
    }
  });

  // 7. Execute Branch and Bound solver
  app.post('/api/branch-bound/start', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const resolved = resolveBoardFromBody(body);
    if (!resolved.ok) {
      res.status(400).json({ error: resolved.error });
      return;
    }

    const nodeLimit = body.nodeLimit !== undefined ? Number(body.nodeLimit) : undefined;
    const strategy = body.strategy === 'dfs-ordered' ? 'dfs-ordered' : 'best-first';

    try {
      const result = solveBranchAndBound(
        resolved.puzzleId,
        resolved.puzzleName,
        resolved.board,
        resolved.scoring,
        { nodeLimit, strategy }
      );
      latestBB = result;
      activePuzzle = {
        id: resolved.puzzleId,
        name: resolved.puzzleName,
        rows: resolved.rows,
        cols: resolved.cols,
        numColours: resolved.numColours,
        board: cloneBoard(resolved.board),
        scoring: resolved.scoring,
        updatedAt: new Date().toISOString(),
      };
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Branch and Bound execution failed.';
      res.status(500).json({ error: message });
    }
  });

  // 8. Fetch latest results for comparison
  app.get('/api/results', (_req: Request, res: Response) => {
    res.json({
      puzzle: activePuzzle,
      backtracking: latestBT
        ? { ...latestBT, events: [], tree: { ...latestBT.tree, nodes: [] } }
        : null,
      branchBound: latestBB
        ? { ...latestBB, events: [], tree: { ...latestBB.tree, nodes: [] } }
        : null,
    });
  });

  // 9. Fetch generated state space tree
  app.get('/api/state-tree', (req: Request, res: Response) => {
    const algo = String(req.query.algo || 'backtracking');
    if (algo === 'branch-bound') {
      res.json({
        algorithm: 'branch-bound',
        puzzleName: latestBB?.puzzleName ?? activePuzzle.name,
        tree: latestBB?.tree ?? null,
        optimalityGuaranteed: latestBB?.optimalityGuaranteed ?? false,
        finalScore: latestBB?.finalScore ?? null,
      });
      return;
    }
    res.json({
      algorithm: 'backtracking',
      puzzleName: latestBT?.puzzleName ?? activePuzzle.name,
      tree: latestBT?.tree ?? null,
      solved: latestBT?.solved ?? false,
      finalScore: latestBT?.finalScore ?? null,
    });
  });

  // 10. Execute full automated test suite
  app.post('/api/testing/run', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const scoring = sanitizeScoring(body.scoring, activePuzzle.scoring);
    try {
      const results = runTestSuite(scoring);
      const passedCount = results.filter(
        (r) => r.backtracking.passed && r.branchBound.passed
      ).length;
      res.json({
        scoring,
        totalCases: results.length,
        passedCount,
        results,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Test suite execution failed.';
      res.status(500).json({ error: message });
    }
  });

  // 11. Optimization Backtracking (fair Q13 comparison against Branch & Bound)
  app.post('/api/backtracking/optimal', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const resolved = resolveBoardFromBody(body);
    if (!resolved.ok) {
      res.status(400).json({ error: resolved.error });
      return;
    }

    const rawLimit = body.nodeLimit !== undefined ? Number(body.nodeLimit) : 25000;
    const nodeLimit = Number.isFinite(rawLimit) ? rawLimit : 25000;
    const groupOrder = body.groupOrder === 'largest-first' ? 'largest-first' : 'row-major';

    try {
      const result = solveBacktrackingOptimal(
        resolved.puzzleId,
        resolved.puzzleName,
        resolved.board,
        resolved.scoring,
        { nodeLimit, groupOrder }
      );
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Optimization Backtracking execution failed.';
      res.status(500).json({ error: message });
    }
  });

  // 12. Guarded Exhaustive reference solver (fair Q7 feasibility comparison)
  app.post('/api/exhaustive/run', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const resolved = resolveBoardFromBody(body);
    if (!resolved.ok) {
      res.status(400).json({ error: resolved.error });
      return;
    }

    const rawMode = String(body.mode ?? 'feasibility');
    const allowedModes: ExhaustiveMode[] = ['full', 'feasibility', 'full-feasibility'];
    const mode: ExhaustiveMode = allowedModes.includes(rawMode as ExhaustiveMode)
      ? (rawMode as ExhaustiveMode)
      : 'feasibility';
    const maxCells = Math.max(4, Math.min(20, Number(body.maxCells) || 16));
    const maxNodes = Math.max(100, Math.min(200000, Number(body.maxNodes) || 50000));
    const maxTimeMs = Math.max(50, Math.min(3000, Number(body.maxTimeMs) || 800));

    try {
      const result = solveExhaustive(resolved.board, resolved.scoring, {
        mode,
        maxCells,
        maxNodes,
        maxTimeMs,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Exhaustive solver execution failed.';
      res.status(500).json({ error: message });
    }
  });

  // 13. Automated reproducible multi-run benchmark suite
  app.post('/api/benchmark/run', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawDataset = String(body.datasetId ?? 'small-exact');
    const allowed: BenchmarkDatasetId[] = ['small-exact', 'curated-presets', 'scaling-seeded'];
    const datasetId: BenchmarkDatasetId = allowed.includes(rawDataset as BenchmarkDatasetId)
      ? (rawDataset as BenchmarkDatasetId)
      : 'small-exact';

    const runsRaw = Number(body.runsPerBoard ?? 5);
    const runsPerBoard = Number.isFinite(runsRaw)
      ? Math.max(5, Math.min(15, Math.floor(runsRaw)))
      : 5;
    const scoring = sanitizeScoring(body.scoring, activePuzzle.scoring);
    const rawMode = String(body.exhaustiveMode ?? 'full-feasibility');
    const allowedModes: ExhaustiveMode[] = ['full', 'feasibility', 'full-feasibility'];
    const exhaustiveMode: ExhaustiveMode = allowedModes.includes(rawMode as ExhaustiveMode)
      ? (rawMode as ExhaustiveMode)
      : 'full-feasibility';

    try {
      const report = runBenchmark({
        datasetId,
        runsPerBoard,
        scoring,
        exhaustiveMode,
      });
      latestBenchmark = report;
      res.json(report);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Benchmark execution failed.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/benchmark/latest', (_req: Request, res: Response) => {
    if (!latestBenchmark) {
      res.status(404).json({ error: 'No benchmark has been executed yet.' });
      return;
    }
    res.json(latestBenchmark);
  });

  app.get('/api/benchmark/export', (req: Request, res: Response) => {
    if (!latestBenchmark) {
      res.status(404).json({ error: 'No benchmark report available to export. Run a benchmark first.' });
      return;
    }
    const format = String(req.query.format ?? 'csv').toLowerCase();
    const safeDataset = latestBenchmark.datasetId.replace(/[^a-z0-9-]/gi, '');
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="same-game-benchmark-${safeDataset}.json"`);
      res.send(benchmarkToJson(latestBenchmark));
      return;
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="same-game-benchmark-${safeDataset}.csv"`);
    res.send(benchmarkToCsv(latestBenchmark));
  });

  // Vite dev middleware vs static production serving
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Same Game Solver server running at http://localhost:${PORT}`);
  });
}

createApp();
