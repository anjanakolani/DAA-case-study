import {
  Board,
  ExhaustiveMode,
  ExhaustiveSearchStatus,
  ExhaustiveSummary,
  ScoringConfig,
} from '../shared/types.ts';
import { cloneBoard, isBoardEmpty } from './board.ts';
import { findValidGroups } from './groupDetection.ts';
import { applyMove, calculateGroupScore } from './moveOperations.ts';

export type ExhaustiveResult = ExhaustiveSummary;

export interface ExhaustiveOptions {
  maxCells?: number;
  maxTerminalPaths?: number;
  maxNodes?: number;
  maxTimeMs?: number;
  /**
   * 'full' (default): explores EVERY legal move sequence to prove maxScore & canClear.
   * 'feasibility': pure unmemoized brute-force DFS that stops as soon as a clearing path is found.
   * 'full-feasibility': pure unmemoized brute-force DFS that checks whether a clearing path exists
   *   WITHOUT stopping on the first solution, WITHOUT memoization, and WITHOUT upper-bound pruning.
   */
  mode?: ExhaustiveMode;
}

/**
 * Independent brute-force reference solver for small Same Game boards.
 * Explores legal move sequences with NO upper bound, NO pruning,
 * and NO duplicate-state memoization.
 *
 * - mode: 'full' (default) acts as an unassailable ground-truth oracle for both
 *   Branch & Bound optimality (maxScore) and Backtracking feasibility (canClear).
 * - mode: 'feasibility' provides an unmemoized brute-force DFS baseline that
 *   stops as soon as the first complete clearing sequence is found.
 * - mode: 'full-feasibility' explores the entire reachable feasibility search tree
 *   without stopping on the first clearing path, counting all nodes visited and
 *   terminal states checked until completion or an explicit safety limit.
 *
 * Guarded by explicit board-size, node, terminal-path, and wall-clock runtime limits
 * so it can never hang on larger puzzles. Never treats an interrupted search as proof
 * that no solution exists.
 */
export function solveExhaustive(
  initialBoard: Board,
  scoring: ScoringConfig,
  maxTerminalPathsOrOptions: number | ExhaustiveOptions = 250000
): ExhaustiveResult {
  const options: ExhaustiveOptions =
    typeof maxTerminalPathsOrOptions === 'number'
      ? { maxTerminalPaths: maxTerminalPathsOrOptions }
      : maxTerminalPathsOrOptions;

  const maxCells = options.maxCells ?? 16;
  const maxTerminalPaths = options.maxTerminalPaths ?? 250000;
  const maxNodes = options.maxNodes ?? 1500000;
  const maxTimeMs = options.maxTimeMs ?? 1500;
  const mode: ExhaustiveMode = options.mode ?? 'full';
  const startTime = performance.now();

  const totalCells = initialBoard.reduce((acc, row) => acc + row.length, 0);
  if (totalCells > maxCells) {
    return {
      maxScore: 0,
      canClear: false,
      maxClearScore: null,
      nodesVisited: 0,
      terminalPathsChecked: 0,
      deadEnds: 0,
      maxDepth: 0,
      executionTimeMs: Number((performance.now() - startTime).toFixed(3)),
      complete: false,
      searchStatus: 'size_limit',
      incompleteReason: 'size_limit',
      mode,
      distinctTerminalScores: [],
    };
  }

  let maxScore = -1;
  let canClear = false;
  let maxClearScore: number | null = null;
  let terminalPathsChecked = 0;
  let deadEnds = 0;
  let nodesVisited = 0;
  let maxDepth = 0;
  let complete = true;
  let stoppedEarlyByClear = false;
  let incompleteReason: ExhaustiveResult['incompleteReason'];
  const distinctScores = new Set<number>();

  const dfs = (board: Board, currentScore: number, depth: number) => {
    if (!complete || stoppedEarlyByClear) return;

    if (nodesVisited >= maxNodes) {
      complete = false;
      incompleteReason = 'node_limit';
      return;
    }

    nodesVisited++;
    if (depth > maxDepth) maxDepth = depth;

    if (nodesVisited % 512 === 0 && performance.now() - startTime > maxTimeMs) {
      complete = false;
      incompleteReason = 'time_limit';
      return;
    }

    const cleared = isBoardEmpty(board);
    const groups = cleared ? [] : findValidGroups(board);

    if (cleared || groups.length === 0) {
      if (terminalPathsChecked >= maxTerminalPaths) {
        complete = false;
        incompleteReason = 'path_limit';
        return;
      }
      terminalPathsChecked++;

      if (mode === 'full-feasibility') {
        if (cleared) {
          canClear = true;
        } else {
          deadEnds++;
        }
        return;
      }

      const finalScore =
        currentScore + (cleared && scoring.completionBonus > 0 ? scoring.completionBonus : 0);
      distinctScores.add(finalScore);
      if (finalScore > maxScore) maxScore = finalScore;
      if (cleared) {
        canClear = true;
        if (maxClearScore === null || finalScore > maxClearScore) {
          maxClearScore = finalScore;
        }
        if (mode === 'feasibility') {
          stoppedEarlyByClear = true;
          return;
        }
      } else {
        deadEnds++;
      }
      return;
    }

    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      const nextBoard = applyMove(board, g.cells);
      const nextScore =
        mode === 'full-feasibility' ? 0 : currentScore + calculateGroupScore(g.size);
      dfs(nextBoard, nextScore, depth + 1);
      if (!complete || stoppedEarlyByClear) return;
    }
  };

  dfs(cloneBoard(initialBoard), 0, 0);

  const searchStatus: ExhaustiveSearchStatus = complete
    ? 'completed'
    : (incompleteReason ?? 'node_limit');

  return {
    maxScore: mode === 'full-feasibility' ? 0 : Math.max(0, maxScore),
    canClear,
    maxClearScore: mode === 'full-feasibility' ? null : maxClearScore,
    nodesVisited,
    terminalPathsChecked,
    deadEnds,
    maxDepth,
    executionTimeMs: Number((performance.now() - startTime).toFixed(3)),
    complete,
    searchStatus,
    incompleteReason,
    mode,
    distinctTerminalScores:
      mode === 'full-feasibility' ? [] : Array.from(distinctScores).sort((a, b) => a - b),
  };
}
