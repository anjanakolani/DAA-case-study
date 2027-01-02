import { Board, ScoringConfig } from '../shared/types.ts';
import { findValidGroups } from './groupDetection.ts';

export const DEFAULT_SCORING: ScoringConfig = {
  groupFormula: 'standard',
  completionBonus: 0,
};

export function cloneBoard(board: Board): Board {
  return board.map((row) => row.slice());
}

export function countRemainingTiles(board: Board): number {
  let count = 0;
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      if (board[r][c] !== 0) count++;
    }
  }
  return count;
}

export function isBoardEmpty(board: Board): boolean {
  return countRemainingTiles(board) === 0;
}

export function countColours(board: Board): Record<number, number> {
  const counts: Record<number, number> = {};
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      const val = board[r][c];
      if (val !== 0) {
        counts[val] = (counts[val] || 0) + 1;
      }
    }
  }
  return counts;
}

export function hasIsolatedColour(board: Board): boolean {
  const counts = countColours(board);
  for (const key of Object.keys(counts)) {
    if (counts[Number(key)] === 1) return true;
  }
  return false;
}

export function getMaxColourId(board: Board): number {
  let maxId = 0;
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      if (board[r][c] > maxId) maxId = board[r][c];
    }
  }
  return maxId;
}

export function validateBoard(board: unknown): {
  valid: boolean;
  error?: string;
  normalized?: Board;
  rows?: number;
  cols?: number;
  numColours?: number;
} {
  if (!Array.isArray(board) || board.length === 0) {
    return { valid: false, error: 'Board must be a non-empty 2D array.' };
  }
  const rows = board.length;
  if (rows > 10) {
    return { valid: false, error: 'Board height must be between 1 and 10 rows.' };
  }
  const firstRow = board[0];
  if (!Array.isArray(firstRow) || firstRow.length === 0) {
    return { valid: false, error: 'Each row must be a non-empty array of integers.' };
  }
  const cols = firstRow.length;
  if (cols > 10) {
    return { valid: false, error: 'Board width must be between 1 and 10 columns.' };
  }

  const normalized: Board = [];
  const colourSet = new Set<number>();

  for (let r = 0; r < rows; r++) {
    const row = board[r];
    if (!Array.isArray(row) || row.length !== cols) {
      return { valid: false, error: `Row ${r} must have exactly ${cols} columns.` };
    }
    const normRow: number[] = [];
    for (let c = 0; c < cols; c++) {
      const val = Number(row[c]);
      if (!Number.isInteger(val) || val < 0 || val > 6) {
        return {
          valid: false,
          error: `Cell (${r}, ${c}) must be an integer between 0 (empty) and 6.`,
        };
      }
      normRow.push(val);
      if (val > 0) colourSet.add(val);
    }
    normalized.push(normRow);
  }

  // Apply gravity & column shift normalization? No, preserve user input exactly
  // unless they explicitly click normalize, so custom coordinates stay faithful.
  return {
    valid: true,
    normalized,
    rows,
    cols,
    numColours: colourSet.size,
  };
}

export function generateRandomBoard(
  rows: number,
  cols: number,
  numColours: number,
  ensureSolvable = false
): Board {
  const safeRows = Math.max(2, Math.min(10, Math.floor(rows)));
  const safeCols = Math.max(2, Math.min(10, Math.floor(cols)));
  const safeColours = Math.max(2, Math.min(6, Math.floor(numColours)));

  if (!ensureSolvable) {
    const grid: Board = [];
    for (let r = 0; r < safeRows; r++) {
      const row: number[] = [];
      for (let c = 0; c < safeCols; c++) {
        row.push(Math.floor(Math.random() * safeColours) + 1);
      }
      grid.push(row);
    }
    return grid;
  }

  // Construct a board guaranteeing at least 2 tiles per colour & rich adjacent groups
  for (let attempt = 0; attempt < 25; attempt++) {
    const grid: Board = Array.from({ length: safeRows }, () =>
      Array.from({ length: safeCols }, () => 1)
    );
    for (let r = 0; r < safeRows; r++) {
      for (let c = 0; c < safeCols; c++) {
        // Slight bias toward matching a neighbor so boards form interesting groups
        const neighbors: number[] = [];
        if (r > 0) neighbors.push(grid[r - 1][c]);
        if (c > 0) neighbors.push(grid[r][c - 1]);
        if (neighbors.length > 0 && Math.random() < 0.42) {
          grid[r][c] = neighbors[Math.floor(Math.random() * neighbors.length)];
        } else {
          grid[r][c] = Math.floor(Math.random() * safeColours) + 1;
        }
      }
    }
    if (!hasIsolatedColour(grid) && findValidGroups(grid).length >= 1) {
      return grid;
    }
  }

  // Fallback paired pattern guaranteed to contain horizontal connected pairs
  const grid: Board = [];
  for (let r = 0; r < safeRows; r++) {
    const row: number[] = [];
    for (let c = 0; c < safeCols; c++) {
      row.push(((Math.floor(c / 2) + r) % safeColours) + 1);
    }
    grid.push(row);
  }
  if (findValidGroups(grid).length === 0) {
    grid[0][1] = grid[0][0];
  }
  return grid;
}

export function boardKey(board: Board): string {
  return board.map((row) => row.join(',')).join(';');
}
