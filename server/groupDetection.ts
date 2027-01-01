import { Board, Coordinate, TileGroup } from '../shared/types.ts';
import { calculateGroupScore } from './moveOperations.ts';

const DIRECTIONS: ReadonlyArray<Coordinate> = [
  [-1, 0], // up
  [1, 0],  // down
  [0, -1], // left
  [0, 1],  // right
];

/**
 * Finds all orthogonally connected same-colour groups of size >= 2 using BFS.
 * Time complexity: O(R * C) per call.
 */
export function findValidGroups(board: Board): TileGroup[] {
  const rows = board.length;
  const cols = rows > 0 ? board[0].length : 0;
  const visited: boolean[][] = Array.from({ length: rows }, () =>
    Array<boolean>(cols).fill(false)
  );

  const groups: TileGroup[] = [];
  let nextId = 1;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const colour = board[r][c];
      if (colour === 0 || visited[r][c]) continue;

      const queue: Coordinate[] = [[r, c]];
      visited[r][c] = true;
      const cells: Coordinate[] = [];

      let head = 0;
      while (head < queue.length) {
        const [cr, cc] = queue[head++];
        cells.push([cr, cc]);

        for (let d = 0; d < DIRECTIONS.length; d++) {
          const nr = cr + DIRECTIONS[d][0];
          const nc = cc + DIRECTIONS[d][1];
          if (
            nr >= 0 &&
            nr < rows &&
            nc >= 0 &&
            nc < cols &&
            !visited[nr][nc] &&
            board[nr][nc] === colour
          ) {
            visited[nr][nc] = true;
            queue.push([nr, nc]);
          }
        }
      }

      if (cells.length >= 2) {
        // Keep cells sorted row-major for deterministic visuals and logs
        cells.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        groups.push({
          id: nextId++,
          colour,
          cells,
          size: cells.length,
          score: calculateGroupScore(cells.length),
        });
      }
    }
  }

  return groups;
}
