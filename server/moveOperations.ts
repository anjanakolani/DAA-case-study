import { Board, Coordinate, MoveRecord, ScoringConfig } from '../shared/types.ts';
import { cloneBoard, isBoardEmpty } from './board.ts';
import { findValidGroups } from './groupDetection.ts';

/**
 * Standard Same Game group-removal scoring formula:
 * Score(n) = (n - 2)^2 for any valid group of size n >= 2.
 */
export function calculateGroupScore(groupSize: number): number {
  if (groupSize < 2) return 0;
  const delta = groupSize - 2;
  return delta * delta;
}

/**
 * Sets selected cells to 0 without applying gravity (used for step-by-step removal animation).
 */
export function removeCellsOnly(board: Board, cells: Coordinate[]): Board {
  const next = cloneBoard(board);
  for (let i = 0; i < cells.length; i++) {
    const [r, c] = cells[i];
    if (r >= 0 && r < next.length && c >= 0 && c < next[0].length) {
      next[r][c] = 0;
    }
  }
  return next;
}

/**
 * Applies downward gravity inside each column and shifts non-empty columns
 * to the left while keeping fixed board dimensions.
 */
export function applyGravityAndShift(board: Board): Board {
  const rows = board.length;
  const cols = rows > 0 ? board[0].length : 0;

  const nonEmptyColumns: number[][] = [];
  for (let c = 0; c < cols; c++) {
    const colTiles: number[] = [];
    for (let r = rows - 1; r >= 0; r--) {
      if (board[r][c] !== 0) {
        colTiles.push(board[r][c]);
      }
    }
    if (colTiles.length > 0) {
      nonEmptyColumns.push(colTiles);
    }
  }

  const result: Board = Array.from({ length: rows }, () =>
    Array<number>(cols).fill(0)
  );
  for (let c = 0; c < nonEmptyColumns.length; c++) {
    const colTiles = nonEmptyColumns[c];
    for (let idx = 0; idx < colTiles.length; idx++) {
      result[rows - 1 - idx][c] = colTiles[idx];
    }
  }

  return result;
}

/**
 * Removes a group of cells, applies downward gravity inside each column,
 * and shifts non-empty columns to the left while keeping fixed board dimensions.
 */
export function applyMove(board: Board, cells: Coordinate[]): Board {
  const cleared = removeCellsOnly(board, cells);
  return applyGravityAndShift(cleared);
}

/**
 * Independently replays a move sequence against an initial board to verify
 * rule legality, scoring correctness, and final board state.
 */
export function verifyMoveSequence(
  initialBoard: Board,
  moves: MoveRecord[],
  scoring: ScoringConfig
): { valid: boolean; recomputedScore: number; finalBoard: Board; error?: string } {
  let current = cloneBoard(initialBoard);
  let totalScore = 0;

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    const groups = findValidGroups(current);
    const targetKey = move.cells
      .map(([r, c]) => `${r},${c}`)
      .sort()
      .join('|');
    const matched = groups.find(
      (g) =>
        g.colour === move.colour &&
        g.cells
          .map(([r, c]) => `${r},${c}`)
          .sort()
          .join('|') === targetKey
    );

    if (!matched) {
      return {
        valid: false,
        recomputedScore: totalScore,
        finalBoard: current,
        error: `Move ${i + 1} is not a valid connected group of size >= 2.`,
      };
    }

    const expectedMoveScore = calculateGroupScore(matched.size);
    if (expectedMoveScore !== move.moveScore) {
      return {
        valid: false,
        recomputedScore: totalScore,
        finalBoard: current,
        error: `Move ${i + 1} score mismatch: expected ${expectedMoveScore}, got ${move.moveScore}.`,
      };
    }

    totalScore += expectedMoveScore;
    current = applyMove(current, matched.cells);
  }

  if (isBoardEmpty(current) && scoring.completionBonus > 0) {
    totalScore += scoring.completionBonus;
  }

  return {
    valid: true,
    recomputedScore: totalScore,
    finalBoard: current,
  };
}
