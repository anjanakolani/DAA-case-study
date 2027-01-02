import { PresetPuzzle } from '../shared/types.ts';

/**
 * Curated test & demonstration puzzles covering all required academic evaluation cases:
 * 1. Multi-score board (multiple solutions with different scores -> B&B strictly beats BT)
 * 2. Dead-end trap (early greedy moves strand single tiles -> forces genuine backtracking)
 * 3. Small tree-study board (compact state space tree easy to inspect live)
 * 4. Completely clearable classic board (showcases gravity and column shifts)
 * 5. No valid moves board (immediate terminal state)
 * 6. Larger stress board (observes branching growth and pruning efficiency)
 */
export const PRESET_PUZZLES: PresetPuzzle[] = [
  {
    id: 'multi-score-4x4',
    name: 'Multi-Score Demo',
    category: 'Multiple Solutions',
    description:
      'A 4×4 board where different move orders clear the entire board with noticeably different total scores. Ideal for contrasting Backtracking against Branch & Bound.',
    rows: 4,
    cols: 4,
    numColours: 3,
    board: [
      [1, 2, 1, 3],
      [1, 2, 2, 3],
      [2, 1, 1, 2],
      [2, 1, 2, 2],
    ],
    expectedNote: 'Multiple clearing sequences with different scores; B&B proves the maximum score.',
  },
  {
    id: 'dead-end-trap-4x4',
    name: 'Dead-End Trap',
    category: 'Backtracking Demo',
    description:
      'Designed so naive first choices isolate a single tile and hit dead ends. Watch Backtracking rewind and recover a valid clearing path.',
    rows: 4,
    cols: 4,
    numColours: 3,
    board: [
      [1, 1, 2, 2],
      [2, 1, 2, 3],
      [2, 3, 3, 3],
      [1, 1, 2, 3],
    ],
    expectedNote: 'Demonstrates dead-end detection, backtracking recovery, and B&B pruning.',
  },
  {
    id: 'tree-study-3x3',
    name: 'Compact Tree Study',
    category: 'State Space Tree',
    description:
      'A crisp 3×3 two-colour board whose complete state space tree is small enough to expand, zoom, and inspect node by node during a viva presentation.',
    rows: 3,
    cols: 3,
    numColours: 2,
    board: [
      [1, 2, 1],
      [1, 1, 2],
      [2, 2, 1],
    ],
    expectedNote: 'Complete exhaustive tree with zero truncation.',
  },
  {
    id: 'clearable-5x4',
    name: 'Gravity & Shift Demo',
    category: 'Clearable Board',
    description:
      'A 5×4 board that clearly illustrates downward gravity after removals and full empty-column collapsing to the left.',
    rows: 4,
    cols: 5,
    numColours: 3,
    board: [
      [1, 2, 2, 3, 3],
      [1, 2, 1, 3, 2],
      [3, 1, 1, 2, 2],
      [3, 3, 2, 2, 1],
    ],
    expectedNote: 'Clearable puzzle with vertical gravity and horizontal column shifting.',
  },
  {
    id: 'no-valid-moves-3x3',
    name: 'No Valid Moves',
    category: 'Edge Case',
    description:
      'No two orthogonally adjacent tiles share a colour. Both algorithms detect termination immediately at the root state.',
    rows: 3,
    cols: 3,
    numColours: 4,
    board: [
      [1, 2, 3],
      [4, 1, 2],
      [3, 4, 1],
    ],
    expectedNote: '0 valid moves. BT fails to clear; B&B returns optimal score 0.',
  },
  {
    id: 'unclearable-with-moves-3x3',
    name: 'Unclearable (With Moves)',
    category: 'Unclearable Board',
    description:
      'Contains valid adjacent pairs, yet every sequence strands an isolated tile. Proves that having valid moves does not guarantee a board is clearable.',
    rows: 3,
    cols: 3,
    numColours: 3,
    board: [
      [1, 1, 2],
      [2, 3, 2],
      [3, 1, 3],
    ],
    expectedNote: 'Valid moves exist, yet 0 clearing paths exist. B&B still maximizes score.',
  },
  {
    id: 'larger-5x5',
    name: 'Performance Stress',
    category: 'Larger Board',
    description:
      'A 5×5 three-colour board to observe exponential branching factor growth, node cap safeguards, and practical pruning rates.',
    rows: 5,
    cols: 5,
    numColours: 3,
    board: [
      [1, 1, 2, 3, 3],
      [2, 1, 2, 2, 3],
      [2, 3, 3, 1, 2],
      [1, 3, 2, 1, 2],
      [1, 2, 2, 1, 1],
    ],
    expectedNote: 'Illustrates exponential worst-case complexity and node-cap honesty.',
  },
];
