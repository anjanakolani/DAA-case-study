import assert from 'node:assert/strict';
import { Board, ScoringConfig } from '../shared/types.ts';
import { solveBacktracking, solveBacktrackingOptimal } from './backtracking.ts';
import { benchmarkToCsv, benchmarkToJson, runBenchmark } from './benchmark.ts';
import { solveBranchAndBound, computeUpperBound } from './branchBound.ts';
import { generateRandomBoard, isBoardEmpty, validateBoard } from './board.ts';
import { solveExhaustive } from './exhaustiveSolver.ts';
import { findValidGroups } from './groupDetection.ts';
import { applyMove, calculateGroupScore, verifyMoveSequence } from './moveOperations.ts';
import { PRESET_PUZZLES } from './presets.ts';
import { runTestSuite } from './testRunner.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const NO_BONUS: ScoringConfig = { groupFormula: 'standard', completionBonus: 0 };
const BONUS_100: ScoringConfig = { groupFormula: 'standard', completionBonus: 100 };
const BONUS_1000: ScoringConfig = { groupFormula: 'standard', completionBonus: 1000 };

// 1. Connected-component detection (orthogonal only, ignores diagonals & size 1 & 0)
test('BFS group detection: orthogonal only, ignores diagonals and isolated tiles', () => {
  const board: Board = [
    [1, 0, 1],
    [0, 1, 0],
    [2, 2, 0],
  ];
  const groups = findValidGroups(board);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].colour, 2);
  assert.equal(groups[0].size, 2);
  assert.equal(groups[0].score, 0);
});

// 2. Group scoring formula for different sizes
test('Scoring formula (n - 2)^2 for sizes 1..7', () => {
  assert.equal(calculateGroupScore(1), 0);
  assert.equal(calculateGroupScore(2), 0);
  assert.equal(calculateGroupScore(3), 1);
  assert.equal(calculateGroupScore(4), 4);
  assert.equal(calculateGroupScore(5), 9);
  assert.equal(calculateGroupScore(6), 16);
  assert.equal(calculateGroupScore(7), 25);
});

// 3. Gravity & empty column left shifting
test('Gravity and empty-column left shift preserve relative order and dimensions', () => {
  const board: Board = [
    [1, 2, 3],
    [4, 2, 5],
    [6, 2, 7],
  ];
  // Remove middle column of 2s
  const next = applyMove(board, [
    [0, 1],
    [1, 1],
    [2, 1],
  ]);
  assert.deepEqual(next, [
    [1, 3, 0],
    [4, 5, 0],
    [6, 7, 0],
  ]);
});

test('Gravity pulls upper tiles down before shifting empty columns left', () => {
  const board: Board = [
    [3, 0, 1],
    [2, 2, 1],
    [2, 3, 3],
  ];
  const next = applyMove(board, [
    [1, 0],
    [2, 0],
    [1, 1],
  ]);
  assert.deepEqual(next, [
    [0, 0, 1],
    [0, 0, 1],
    [3, 3, 3],
  ]);
});

// 4. Completion bonus upper-bound bug regression test
test('B&B never wrongly prunes a clearing move when completionBonus > 0', () => {
  // Two ways to clear:
  // Path A: clear colour 1 pair (0) -> colour 2 pair (0) -> colour 1 quad? Wait:
  // Colour 1 has 4 tiles, colour 2 has 2 tiles in middle blocking 1s.
  // Clear 2s (size 2 -> 0), then 1s merge into 4 (4 pts) + 100 bonus = 104.
  // Or clear left 1 pair (0), then right 1 pair (0), then 2 pair (0) + 100 = 100.
  const board: Board = [
    [1, 2, 1],
    [1, 2, 1],
  ];
  const ex = solveExhaustive(board, BONUS_100);
  assert.equal(ex.canClear, true);
  assert.equal(ex.maxScore, 104);

  const bbBest = solveBranchAndBound('bonus-reg', 'Bonus Reg', board, BONUS_100, {
    strategy: 'best-first',
    nodeLimit: 5000,
  });
  const bbDfs = solveBranchAndBound('bonus-reg', 'Bonus Reg', board, BONUS_100, {
    strategy: 'dfs-ordered',
    nodeLimit: 5000,
  });
  assert.equal(bbBest.finalScore, 104);
  assert.equal(bbDfs.finalScore, 104);
  assert.equal(bbBest.cleared, true);
  assert.equal(bbDfs.cleared, true);

  // Also test UB on empty board directly
  const emptyUB = computeUpperBound(
    [
      [0, 0],
      [0, 0],
    ],
    BONUS_100
  );
  assert.equal(emptyUB.totalUpperBound, 100);
  assert.equal(emptyUB.bonusUpperBound, 100);
});

// 5. Board with no valid moves
test('No valid moves board: BT fails to clear, B&B proves optimal score 0', () => {
  const board: Board = [
    [1, 2, 3],
    [4, 1, 2],
    [3, 4, 1],
  ];
  const ex = solveExhaustive(board, BONUS_100);
  const bt = solveBacktracking('nvm', 'NVM', board, BONUS_100);
  const bb = solveBranchAndBound('nvm', 'NVM', board, BONUS_100);

  assert.equal(ex.canClear, false);
  assert.equal(ex.maxScore, 0);
  assert.equal(bt.cleared, false);
  assert.equal(bt.stats.deadEnds, 1);
  assert.equal(bb.cleared, false);
  assert.equal(bb.finalScore, 0);
  assert.equal(bb.optimalityGuaranteed, true);
});

// 6. Board with valid moves that CANNOT be completely cleared
test('Unclearable board WITH valid moves: BT proves unsolvable, B&B matches exhaustive', () => {
  const board: Board = [
    [1, 1, 2],
    [2, 3, 2],
    [3, 1, 3],
  ];
  assert.ok(findValidGroups(board).length > 0, 'Must have at least one valid move');
  const ex = solveExhaustive(board, NO_BONUS);
  const bt = solveBacktracking('unclear', 'Unclear', board, NO_BONUS);
  const bb = solveBranchAndBound('unclear', 'Unclear', board, NO_BONUS);

  assert.equal(ex.canClear, false);
  assert.equal(bt.cleared, false);
  assert.ok(bt.stats.deadEnds > 0);
  assert.equal(bb.optimalityGuaranteed, true);
  assert.equal(bb.finalScore, ex.maxScore);
  assert.equal(bb.cleared, false);

  // Even with bonus = 1000, still cannot be cleared
  const bbBonus = solveBranchAndBound('unclear', 'Unclear', board, BONUS_1000);
  assert.equal(bbBonus.cleared, false);
  assert.equal(bbBonus.finalScore, ex.maxScore);
});

// 7. Board with multiple solutions and different possible final scores
test('Multi-solution board with different scores: B&B strictly beats naive BT and matches exhaustive', () => {
  const board: Board = [
    [1, 2, 1],
    [1, 2, 1],
    [1, 2, 1],
  ];
  const ex = solveExhaustive(board, NO_BONUS);
  assert.equal(ex.canClear, true);
  assert.ok(ex.distinctTerminalScores.length >= 2, 'Should have multiple distinct scores');

  const bt = solveBacktracking('multi', 'Multi', board, NO_BONUS, { groupOrder: 'row-major' });
  const bb = solveBranchAndBound('multi', 'Multi', board, NO_BONUS, { strategy: 'best-first' });

  assert.equal(bt.cleared, true);
  assert.equal(bb.optimalityGuaranteed, true);
  assert.equal(bb.finalScore, ex.maxScore);
  assert.ok(bb.finalScore >= bt.finalScore);
  // In this board, clearing 2s first (1 pt) merges 6 ones into (6-2)^2 = 16 -> total 17!
  assert.equal(bb.finalScore, 17);
  // Row-major BT clears left 1s (1) -> 2s (1) -> right 1s (1) = 3!
  assert.equal(bt.finalScore, 3);
});

// 8. Verify every single preset puzzle & cross-check small presets against exhaustive solver
for (const preset of PRESET_PUZZLES) {
  for (const scoring of [NO_BONUS, BONUS_100]) {
    test(`Preset "${preset.name}" (bonus=${scoring.completionBonus}): replay & optimality checks`, () => {
      const bt = solveBacktracking(preset.id, preset.name, preset.board, scoring, {
        nodeLimit: 8000,
        groupOrder: 'row-major',
      });
      const bb = solveBranchAndBound(preset.id, preset.name, preset.board, scoring, {
        nodeLimit: 12000,
        strategy: 'best-first',
      });
      const bbDfs = solveBranchAndBound(preset.id, preset.name, preset.board, scoring, {
        nodeLimit: 12000,
        strategy: 'dfs-ordered',
      });

      const btVer = verifyMoveSequence(preset.board, bt.moveSequence, scoring);
      assert.equal(btVer.valid, true, btVer.error);
      assert.equal(btVer.recomputedScore, bt.finalScore);
      if (bt.cleared) assert.equal(isBoardEmpty(btVer.finalBoard), true);

      const bbVer = verifyMoveSequence(preset.board, bb.moveSequence, scoring);
      assert.equal(bbVer.valid, true, bbVer.error);
      assert.equal(bbVer.recomputedScore, bb.finalScore);
      if (bb.cleared) assert.equal(isBoardEmpty(bbVer.finalBoard), true);

      const bbDfsVer = verifyMoveSequence(preset.board, bbDfs.moveSequence, scoring);
      assert.equal(bbDfsVer.valid, true, bbDfsVer.error);
      assert.equal(bbDfsVer.recomputedScore, bbDfs.finalScore);

      if (bb.optimalityGuaranteed && bbDfs.optimalityGuaranteed) {
        assert.equal(bb.finalScore, bbDfs.finalScore, 'best-first and dfs-ordered must agree on optimal score');
      }
      if (bb.optimalityGuaranteed && bt.cleared) {
        assert.ok(bb.finalScore >= bt.finalScore, 'B&B optimal must be >= BT score');
      }

      // Cross-check against independent exhaustive reference solver for small boards (<= 9 tiles)
      if (preset.rows * preset.cols <= 9) {
        const ex = solveExhaustive(preset.board, scoring);
        assert.equal(ex.complete, true);
        assert.equal(bb.optimalityGuaranteed, true);
        assert.equal(bb.finalScore, ex.maxScore, `B&B (${bb.finalScore}) must match exhaustive (${ex.maxScore})`);
        assert.equal(bt.cleared, ex.canClear, `BT clearable (${bt.cleared}) must match exhaustive (${ex.canClear})`);
      }

      console.log(
        `      [BT: cleared=${bt.cleared} score=${bt.finalScore} nodes=${bt.stats.nodesExplored} dead=${bt.stats.deadEnds} bt=${bt.stats.backtracks}] ` +
        `[B&B: opt=${bb.optimalityGuaranteed} cleared=${bb.cleared} score=${bb.finalScore} nodes=${bb.stats.nodesExplored} pruned=${bb.stats.nodesPruned}]`
      );
    });
  }
}

// 9. Distinct colour count in validateBoard
test('validateBoard counts distinct colours rather than max colour ID', () => {
  const sparse = validateBoard([
    [2, 2],
    [5, 5],
  ]);
  assert.equal(sparse.valid, true);
  assert.equal(sparse.numColours, 2);

  const empty = validateBoard([
    [0, 0],
    [0, 0],
  ]);
  assert.equal(empty.valid, true);
  assert.equal(empty.numColours, 0);

  const single = validateBoard([
    [0, 6],
    [6, 0],
  ]);
  assert.equal(single.valid, true);
  assert.equal(single.numColours, 1);
});

// 10. Random playable board generator verified by connected-group detection
test('generateRandomBoard(ensurePlayable=true) always contains at least one valid connected group', () => {
  const configs: [number, number, number][] = [
    [2, 2, 2],
    [3, 3, 4],
    [4, 4, 5],
    [5, 5, 6],
    [7, 7, 6],
  ];
  for (const [rows, cols, colours] of configs) {
    for (let i = 0; i < 20; i++) {
      const board = generateRandomBoard(rows, cols, colours, true);
      const groups = findValidGroups(board);
      assert.ok(
        groups.length >= 1,
        `Expected >= 1 valid connected group for ${rows}x${cols} (${colours} colours)`
      );
    }
  }
});

// 11. Event truncation preserves final execution status event (note: solvers clamp maxEvents >= 100, nodeLimit >= 50)
test('BT and B&B preserve final status event even when eventsTruncated is true', () => {
  const btTruncBoard: Board = [
    [1, 1, 2, 2, 3],
    [2, 3, 1, 2, 3],
    [3, 2, 2, 1, 1],
    [1, 2, 3, 3, 2],
    [2, 1, 1, 2, 3],
  ];
  const btTrunc = solveBacktracking('bt-trunc', 'BT Trunc', btTruncBoard, NO_BONUS, {
    maxEvents: 100,
    nodeLimit: 5000,
    groupOrder: 'row-major',
  });
  assert.equal(btTrunc.eventsTruncated, true, `Expected BT eventsTruncated=true (got ${btTrunc.events.length} events)`);
  assert.equal(btTrunc.events.length, 100);
  const btTruncLast = btTrunc.events[btTrunc.events.length - 1].type;
  assert.ok(
    ['solution_found', 'no_solution', 'limit_reached'].includes(btTruncLast),
    `Expected final status event, got ${btTruncLast}`
  );

  const larger = PRESET_PUZZLES.find((p) => p.id === 'larger-5x5')!;
  const bbTrunc = solveBranchAndBound(larger.id, larger.name, larger.board, NO_BONUS, {
    maxEvents: 100,
    nodeLimit: 5000,
    strategy: 'best-first',
  });
  assert.equal(bbTrunc.eventsTruncated, true, `Expected B&B eventsTruncated=true (got ${bbTrunc.events.length} events)`);
  assert.equal(bbTrunc.events.length, 100);
  assert.equal(bbTrunc.events[bbTrunc.events.length - 1].type, 'search_complete');

  // Also test limit_reached preservation under nodeLimit=50 + maxEvents=100 on a 7x7 board
  const dense7x7: Board = [
    [1, 1, 2, 3, 4, 5, 6],
    [2, 1, 2, 3, 4, 5, 6],
    [2, 3, 3, 4, 5, 6, 1],
    [3, 4, 4, 5, 6, 1, 2],
    [4, 5, 5, 6, 1, 2, 3],
    [5, 6, 6, 1, 2, 3, 4],
    [6, 6, 1, 2, 3, 4, 5],
  ];
  const btLim = solveBacktracking('bt-lim-7x7', 'BT Lim 7x7', dense7x7, NO_BONUS, {
    maxEvents: 100,
    nodeLimit: 50,
    groupOrder: 'row-major',
  });
  assert.equal(btLim.searchStatus, 'limit_reached');
  assert.equal(btLim.eventsTruncated, true);
  assert.equal(btLim.events.length, 100);
  assert.equal(btLim.events[btLim.events.length - 1].type, 'limit_reached');

  const bbLim = solveBranchAndBound('bb-lim-7x7', 'BB Lim 7x7', dense7x7, NO_BONUS, {
    maxEvents: 100,
    nodeLimit: 50,
    strategy: 'best-first',
  });
  assert.equal(bbLim.searchStatus, 'limit_reached');
  assert.equal(bbLim.optimalityGuaranteed, false);
  assert.equal(bbLim.eventsTruncated, true);
  assert.equal(bbLim.events.length, 100);
  assert.equal(bbLim.events[bbLim.events.length - 1].type, 'limit_reached');
});

// 12. Dead-End Trap explicit verification (backtracking recovery + exhaustive agreement)
test('Dead-End Trap genuinely hits dead ends, backtracks, clears, and matches exhaustive solver', () => {
  const trap = PRESET_PUZZLES.find((p) => p.id === 'dead-end-trap-4x4')!;
  const ex = solveExhaustive(trap.board, NO_BONUS);
  assert.equal(ex.complete, true);
  assert.equal(ex.canClear, true);

  const btRow = solveBacktracking(trap.id, trap.name, trap.board, NO_BONUS, {
    groupOrder: 'row-major',
    nodeLimit: 8000,
  });
  assert.equal(btRow.cleared, true);
  assert.ok(btRow.stats.deadEnds > 0, 'Expected dead ends on row-major order');
  assert.ok(btRow.stats.backtracks > 0, 'Expected backtracks on row-major order');
  const btRowVer = verifyMoveSequence(trap.board, btRow.moveSequence, NO_BONUS);
  assert.equal(btRowVer.valid, true);
  assert.equal(isBoardEmpty(btRowVer.finalBoard), true);

  const btLargest = solveBacktracking(trap.id, trap.name, trap.board, NO_BONUS, {
    groupOrder: 'largest-first',
    nodeLimit: 8000,
  });
  assert.equal(btLargest.cleared, true);
  assert.ok(btLargest.stats.deadEnds > 0, 'Expected dead ends on largest-first order');
  assert.ok(btLargest.stats.backtracks > 0, 'Expected backtracks on largest-first order');

  const bbNoBonus = solveBranchAndBound(trap.id, trap.name, trap.board, NO_BONUS, {
    nodeLimit: 12000,
  });
  assert.equal(bbNoBonus.optimalityGuaranteed, true);
  assert.equal(bbNoBonus.finalScore, ex.maxScore);

  const exBonus = solveExhaustive(trap.board, BONUS_100);
  const bbBonus = solveBranchAndBound(trap.id, trap.name, trap.board, BONUS_100, {
    nodeLimit: 12000,
  });
  assert.equal(bbBonus.optimalityGuaranteed, true);
  assert.equal(bbBonus.finalScore, exBonus.maxScore);
  assert.equal(bbBonus.cleared, true);
});

// 13. Exhaustive reference solver refuses oversized boards safely
test('Exhaustive reference solver enforces maxCells guard without hanging', () => {
  const big5x5 = PRESET_PUZZLES.find((p) => p.id === 'larger-5x5')!;
  const res = solveExhaustive(big5x5.board, NO_BONUS);
  assert.equal(res.complete, false);
  assert.equal(res.incompleteReason, 'size_limit');
});

// 14. 7x7 stress tests (6-colour dense board + clearable 7x7 board)
test('7x7 stress test (6 colours): safe termination, honest status, legal replay', () => {
  const board7x7: Board = [
    [1, 1, 2, 3, 4, 5, 6],
    [2, 1, 2, 3, 4, 5, 6],
    [2, 3, 3, 4, 5, 6, 1],
    [3, 4, 4, 5, 6, 1, 2],
    [4, 5, 5, 6, 1, 2, 3],
    [5, 6, 6, 1, 2, 3, 4],
    [6, 6, 1, 2, 3, 4, 5],
  ];
  const bt = solveBacktracking('stress-7x7', 'Stress 7x7', board7x7, NO_BONUS, {
    nodeLimit: 400,
    maxEvents: 120,
    maxTreeNodes: 80,
    groupOrder: 'row-major',
  });
  const bb = solveBranchAndBound('stress-7x7', 'Stress 7x7', board7x7, NO_BONUS, {
    nodeLimit: 400,
    maxEvents: 120,
    maxTreeNodes: 80,
    strategy: 'best-first',
  });

  const btVer = verifyMoveSequence(board7x7, bt.moveSequence, NO_BONUS);
  const bbVer = verifyMoveSequence(board7x7, bb.moveSequence, NO_BONUS);
  assert.equal(btVer.valid, true, btVer.error);
  assert.equal(bbVer.valid, true, bbVer.error);
  assert.equal(bt.searchStatus, bt.stats.limitReached ? 'limit_reached' : 'completed');
  assert.equal(bb.searchStatus, bb.limitReached ? 'limit_reached' : 'completed');
  assert.equal(bb.optimalityGuaranteed, !bb.limitReached);
  assert.ok(bb.stats.frontierPeakSize >= 1);
  assert.ok(bb.stats.statesCached >= 1);
  const btLast = bt.events[bt.events.length - 1];
  const bbLast = bb.events[bb.events.length - 1];
  assert.ok(['solution_found', 'no_solution', 'limit_reached'].includes(btLast.type));
  assert.ok(['search_complete', 'limit_reached'].includes(bbLast.type));
});

test('7x7 stress test (clearable 2-colour bands): completes safely with verified clearing sequence', () => {
  const clearable7x7: Board = Array.from({ length: 7 }, (_, r) =>
    Array.from({ length: 7 }, () => (r < 4 ? 1 : 2))
  );
  const bt = solveBacktracking('clear-7x7', 'Clear 7x7', clearable7x7, BONUS_100, {
    nodeLimit: 200,
    maxEvents: 120,
    maxTreeNodes: 80,
  });
  const bb = solveBranchAndBound('clear-7x7', 'Clear 7x7', clearable7x7, BONUS_100, {
    nodeLimit: 200,
    maxEvents: 120,
    maxTreeNodes: 80,
  });
  assert.equal(bt.cleared, true);
  assert.equal(bt.searchStatus, 'completed');
  assert.equal(bb.cleared, true);
  assert.equal(bb.optimalityGuaranteed, true);
  // 28 ones -> (28-2)^2 = 676; 21 twos -> (21-2)^2 = 361; + 100 bonus = 1137
  assert.equal(bb.finalScore, 1137);
});

// 15. Integrated runTestSuite passes all expected puzzle properties
test('runTestSuite passes all preset property checks (bonus=0 and bonus=100)', () => {
  for (const scoring of [NO_BONUS, BONUS_100]) {
    const results = runTestSuite(scoring);
    assert.equal(results.length, PRESET_PUZZLES.length);
    for (const r of results) {
      assert.equal(
        r.backtracking.passed,
        true,
        `${r.name} BT failed (bonus=${scoring.completionBonus}): ${r.backtracking.note}`
      );
      assert.equal(
        r.branchBound.passed,
        true,
        `${r.name} B&B failed (bonus=${scoring.completionBonus}): ${r.branchBound.note}`
      );
    }
  }
});

// 16. Board validation rejects malformed inputs safely
test('validateBoard rejects non-rectangular, out-of-range colours, and oversized grids', () => {
  assert.equal(validateBoard([]).valid, false);
  assert.equal(validateBoard([[1, 2], [1]]).valid, false);
  assert.equal(validateBoard([[0, 7], [1, 1]]).valid, false);
  assert.equal(validateBoard([[-1, 1], [1, 1]]).valid, false);
  const tooBig = Array.from({ length: 11 }, () => Array<number>(2).fill(1));
  assert.equal(validateBoard(tooBig).valid, false);
});

// 17. Optimization Backtracking matches Exhaustive oracle & B&B on small boards (both bonus=0 & bonus=100)
test('solveBacktrackingOptimal matches Exhaustive maxScore and B&B on small boards (bonus 0 and 100)', () => {
  const boards: { name: string; board: Board }[] = [
    {
      name: '2x3 merge',
      board: [
        [1, 2, 1],
        [1, 2, 1],
      ],
    },
    {
      name: '3x3 multi-score',
      board: [
        [1, 2, 1],
        [1, 2, 1],
        [1, 2, 1],
      ],
    },
    {
      name: '3x3 unclearable',
      board: [
        [1, 1, 2],
        [2, 3, 2],
        [3, 1, 3],
      ],
    },
    {
      name: '3x3 no moves',
      board: [
        [1, 2, 3],
        [4, 1, 2],
        [3, 4, 1],
      ],
    },
    {
      name: '3x3 tree study',
      board: [
        [1, 2, 1],
        [1, 1, 2],
        [2, 2, 1],
      ],
    },
  ];

  for (const { name, board } of boards) {
    for (const scoring of [NO_BONUS, BONUS_100]) {
      const ex = solveExhaustive(board, scoring, { mode: 'full' });
      const btOpt = solveBacktrackingOptimal(`opt-${name}`, name, board, scoring, {
        nodeLimit: 50000,
      });
      const bb = solveBranchAndBound(`bb-${name}`, name, board, scoring, {
        nodeLimit: 20000,
        strategy: 'best-first',
      });

      assert.equal(ex.complete, true, `${name} exhaustive must complete`);
      assert.equal(btOpt.searchStatus, 'completed', `${name} BT-Opt must complete`);
      assert.equal(btOpt.optimalityGuaranteed, true);
      assert.equal(bb.optimalityGuaranteed, true);
      assert.equal(
        btOpt.finalScore,
        ex.maxScore,
        `${name} (bonus=${scoring.completionBonus}): BT-Opt (${btOpt.finalScore}) must match Exhaustive (${ex.maxScore})`
      );
      assert.equal(
        bb.finalScore,
        ex.maxScore,
        `${name} (bonus=${scoring.completionBonus}): B&B (${bb.finalScore}) must match Exhaustive (${ex.maxScore})`
      );

      const ver = verifyMoveSequence(board, btOpt.moveSequence, scoring);
      assert.equal(ver.valid, true, ver.error);
      assert.equal(ver.recomputedScore, btOpt.finalScore);
    }
  }
});

// 18. Upper-bound admissibility verified across ALL reachable states of a small board
test('Upper bound is strictly admissible (never underestimates) on every reachable state', () => {
  const start: Board = [
    [1, 2, 1],
    [1, 2, 1],
    [1, 2, 1],
  ];
  for (const scoring of [NO_BONUS, BONUS_100]) {
    const visited = new Set<string>();
    const checkState = (b: Board) => {
      const k = b.map((r) => r.join(',')).join(';');
      if (visited.has(k)) return;
      visited.add(k);

      const ex = solveExhaustive(b, scoring, { mode: 'full' });
      assert.equal(ex.complete, true);
      const ub = computeUpperBound(b, scoring).totalUpperBound;
      assert.ok(
        ub >= ex.maxScore,
        `UB (${ub}) underestimated true maxScore (${ex.maxScore}) for state ${k} (bonus=${scoring.completionBonus})`
      );

      const groups = findValidGroups(b);
      for (const g of groups) {
        checkState(applyMove(b, g.cells));
      }
    };
    checkState(start);
    assert.ok(visited.size >= 5);
  }
});

// 19. Exhaustive solver exposes nodesVisited, maxDepth, executionTimeMs, and enforces node_limit
test('solveExhaustive exposes nodesVisited, timing, feasibility mode, and node_limit guard', () => {
  const board: Board = [
    [1, 2, 1],
    [1, 2, 1],
    [1, 2, 1],
  ];
  const full = solveExhaustive(board, NO_BONUS, { mode: 'full' });
  assert.equal(full.complete, true);
  assert.equal(full.searchStatus, 'completed');
  assert.equal(full.mode, 'full');
  assert.ok(full.nodesVisited > 0);
  assert.ok(full.maxDepth > 0);
  assert.ok(full.executionTimeMs >= 0);

  const feas = solveExhaustive(board, NO_BONUS, { mode: 'feasibility' });
  assert.equal(feas.complete, true);
  assert.equal(feas.searchStatus, 'completed');
  assert.equal(feas.mode, 'feasibility');
  assert.equal(feas.canClear, true);
  assert.ok(feas.nodesVisited <= full.nodesVisited);

  const limited = solveExhaustive(board, NO_BONUS, { mode: 'full', maxNodes: 3 });
  assert.equal(limited.complete, false);
  assert.equal(limited.searchStatus, 'node_limit');
  assert.equal(limited.incompleteReason, 'node_limit');
});

// 19b. Exhaustive full-feasibility mode explores entire search tree without memoization or early exit
test('solveExhaustive full-feasibility explores all paths without stopping early and reports searchStatus', () => {
  const clearable: Board = [
    [1, 2, 1],
    [1, 2, 1],
    [1, 2, 1],
  ];
  const full = solveExhaustive(clearable, NO_BONUS, { mode: 'full' });
  const early = solveExhaustive(clearable, NO_BONUS, { mode: 'feasibility' });
  const fullFeas = solveExhaustive(clearable, NO_BONUS, { mode: 'full-feasibility' });

  assert.equal(fullFeas.mode, 'full-feasibility');
  assert.equal(fullFeas.searchStatus, 'completed');
  assert.equal(fullFeas.complete, true);
  assert.equal(fullFeas.canClear, true);
  assert.equal(fullFeas.canClear, full.canClear);
  // Must explore the exact same entire reachable tree as 'full' (no memoization, no early exit, no UB pruning)
  assert.equal(fullFeas.nodesVisited, full.nodesVisited);
  assert.equal(fullFeas.terminalPathsChecked, full.terminalPathsChecked);
  assert.equal(fullFeas.deadEnds, full.deadEnds);
  assert.equal(fullFeas.maxDepth, full.maxDepth);
  // Must visit strictly more nodes than early-stopping 'feasibility' on this multi-solution board
  assert.ok(fullFeas.nodesVisited > early.nodesVisited);
  assert.ok(fullFeas.terminalPathsChecked > early.terminalPathsChecked);
  assert.ok(fullFeas.executionTimeMs >= 0);
  // Feasibility-only mode does not track scoring
  assert.equal(fullFeas.distinctTerminalScores.length, 0);
  assert.equal(fullFeas.maxClearScore, null);

  // Unclearable board agrees with ordinary BT (with memoization) and visits >= BT nodes
  const unclear: Board = [
    [1, 1, 2],
    [2, 3, 2],
    [3, 1, 3],
  ];
  const bt = solveBacktracking('q7-unclear', 'Q7 Unclear', unclear, NO_BONUS);
  const fullFeasUnclear = solveExhaustive(unclear, NO_BONUS, { mode: 'full-feasibility' });
  assert.equal(fullFeasUnclear.searchStatus, 'completed');
  assert.equal(fullFeasUnclear.canClear, false);
  assert.equal(fullFeasUnclear.canClear, bt.cleared);
  assert.ok(fullFeasUnclear.nodesVisited >= bt.stats.nodesExplored);

  // Node-limit interruption is distinguished cleanly from completion
  const nodeLimited = solveExhaustive(clearable, NO_BONUS, {
    mode: 'full-feasibility',
    maxNodes: 4,
  });
  assert.equal(nodeLimited.complete, false);
  assert.equal(nodeLimited.searchStatus, 'node_limit');
  assert.equal(nodeLimited.incompleteReason, 'node_limit');

  // Time-limit interruption is distinguished cleanly from completion
  const larger = PRESET_PUZZLES.find((p) => p.id === 'clearable-5x4')!;
  const timeLimited = solveExhaustive(larger.board, NO_BONUS, {
    mode: 'full-feasibility',
    maxCells: 20,
    maxNodes: 1500000,
    maxTerminalPaths: 1500000,
    maxTimeMs: 0,
  });
  assert.equal(timeLimited.complete, false);
  assert.equal(timeLimited.searchStatus, 'time_limit');
  assert.equal(timeLimited.incompleteReason, 'time_limit');

  // Size-limit interruption is distinguished cleanly
  const sizeLimited = solveExhaustive(larger.board, NO_BONUS, {
    mode: 'full-feasibility',
    maxCells: 16,
  });
  assert.equal(sizeLimited.complete, false);
  assert.equal(sizeLimited.searchStatus, 'size_limit');
  assert.equal(sizeLimited.incompleteReason, 'size_limit');
});

// 20. Optimization Backtracking reports limit_reached honestly without claiming optimality
test('solveBacktrackingOptimal reports limit_reached honestly and never claims optimality', () => {
  const larger = PRESET_PUZZLES.find((p) => p.id === 'larger-5x5')!;
  const res = solveBacktrackingOptimal(larger.id, larger.name, larger.board, NO_BONUS, {
    nodeLimit: 50,
  });
  assert.equal(res.searchStatus, 'limit_reached');
  assert.equal(res.limitReached, true);
  assert.equal(res.optimalityGuaranteed, false);
  const ver = verifyMoveSequence(larger.board, res.moveSequence, NO_BONUS);
  assert.equal(ver.valid, true);
  assert.equal(ver.recomputedScore, res.finalScore);
});

// 21. Reproducible benchmark engine produces >=5 runs, exact matches, and valid CSV/JSON exports
test('runBenchmark executes >=5 runs, defaults to full-feasibility for Q7, matches exact scores, and exports CSV/JSON', () => {
  const report = runBenchmark({
    datasetId: 'small-exact',
    runsPerBoard: 5,
    scoring: NO_BONUS,
  });
  assert.equal(report.experimentA.exhaustiveMode, 'full-feasibility');
  assert.equal(report.runsPerBoard, 5);
  assert.ok(report.experimentA.rows.length >= 5);
  assert.equal(report.experimentA.rows.length, report.experimentB.rows.length);

  for (const row of report.experimentA.rows) {
    assert.equal(row.agreement, true, `Exp A disagreement on ${row.boardName}`);
    assert.equal(row.ordinaryBacktracking.runs, 5);
    assert.equal(row.ordinaryBacktracking.searchStatus, 'completed');
    assert.equal(row.exhaustiveSearch.runs, 5);
    assert.equal(row.exhaustiveSearch.searchStatus, 'completed');
    assert.ok(row.exhaustiveSearch.nodesVisited > 0);
    assert.ok((row.exhaustiveSearch.terminalPathsChecked ?? 0) > 0);
  }
  for (const row of report.experimentB.rows) {
    assert.equal(row.scoresMatch, true, `Exp B score mismatch on ${row.boardName}`);
    assert.equal(row.optimizationBacktracking.finalScore, row.branchAndBound.finalScore);
    assert.equal(row.optimizationBacktracking.runs, 5);
    assert.equal(row.branchAndBound.runs, 5);
  }

  const csv = benchmarkToCsv(report);
  assert.ok(csv.startsWith('experiment,objective,dataset,'));
  assert.ok(csv.includes('exhaustive-full-feasibility'));
  assert.ok(csv.includes('terminal_paths_checked'));
  assert.ok(csv.includes('search_status'));
  assert.ok(csv.includes('backtracking-optimal'));
  assert.ok(csv.includes('branch-bound-best-first'));

  const jsonParsed = JSON.parse(benchmarkToJson(report));
  assert.equal(jsonParsed.datasetId, 'small-exact');
  assert.equal(jsonParsed.experimentA.exhaustiveMode, 'full-feasibility');
});

// 22. Environment metadata, sample stdDevTimeMs, and CSV export header/value verification
test('runBenchmark captures dynamic environment metadata and finite stdDevTimeMs matching CSV export', () => {
  const report = runBenchmark({
    datasetId: 'small-exact',
    runsPerBoard: 5,
    scoring: NO_BONUS,
  });

  assert.ok(report.environment, 'Expected report.environment metadata');
  const env = report.environment!;
  for (const field of [
    env.platform,
    env.osRelease,
    env.arch,
    env.nodeVersion,
    env.cpuModel,
    env.runtimeContext,
    env.note,
  ]) {
    assert.equal(typeof field, 'string');
    assert.ok(field.trim().length > 0);
  }
  assert.ok(
    (typeof env.cpuCores === 'number' && env.cpuCores >= 1) || env.cpuCores === null,
    'cpuCores must be positive number or null'
  );

  for (let i = 0; i < report.experimentA.rows.length; i++) {
    const rowA = report.experimentA.rows[i];
    const rowB = report.experimentB.rows[i];
    // Q7 & Q13 use identical board dimensions & tile counts
    assert.equal(rowA.boardId, rowB.boardId);
    assert.equal(rowA.rows, rowB.rows);
    assert.equal(rowA.cols, rowB.cols);
    assert.equal(rowA.totalTiles, rowB.totalTiles);
    assert.equal(rowA.numColours, rowB.numColours);

    for (const metrics of [
      rowA.ordinaryBacktracking,
      rowA.exhaustiveSearch,
      rowB.optimizationBacktracking,
      rowB.branchAndBound,
    ]) {
      assert.equal(typeof metrics.stdDevTimeMs, 'number');
      assert.ok(Number.isFinite(metrics.stdDevTimeMs!) && metrics.stdDevTimeMs! >= 0);
    }
  }

  const csvLines = benchmarkToCsv(report).trim().split('\n');
  const headers = csvLines[0].split(',');
  const stdIdx = headers.indexOf('std_dev_time_ms');
  assert.ok(stdIdx >= 0, 'CSV header must include std_dev_time_ms');
  assert.equal(csvLines.length, 1 + (report.experimentA.rows.length + report.experimentB.rows.length) * 2);
  for (const line of csvLines.slice(1)) {
    const cols = line.split(',');
    const val = Number(cols[stdIdx]);
    assert.ok(Number.isFinite(val) && val >= 0, `Invalid std_dev_time_ms in CSV: ${cols[stdIdx]}`);
  }
});

// 23. Curated presets 20-tile board keeps size_limit honest and never claims unsolvable
test('curated-presets keeps 20-tile Gravity & Shift Demo honestly marked size_limit with agreement=null', () => {
  const report = runBenchmark({
    datasetId: 'curated-presets',
    runsPerBoard: 5,
    scoring: NO_BONUS,
    exhaustiveMode: 'full-feasibility',
  });
  const twentyTile = report.experimentA.rows.find((r) => r.totalTiles === 20);
  assert.ok(twentyTile, 'Expected 20-tile Gravity & Shift Demo in curated-presets');
  assert.equal(twentyTile!.boardName, 'Gravity & Shift Demo');
  assert.equal(twentyTile!.exhaustiveSearch.searchStatus, 'size_limit');
  assert.equal(twentyTile!.exhaustiveSearch.completed, false);
  assert.equal(twentyTile!.exhaustiveSearch.incompleteReason, 'size_limit');
  assert.equal(twentyTile!.agreement, null, 'Incomplete exhaustive run must yield agreement=null');
  assert.equal(twentyTile!.ordinaryBacktracking.cleared, true, 'BT still clears the 20-tile board');
  assert.equal(twentyTile!.ordinaryBacktracking.searchStatus, 'completed');
});

// 24. Q13 identical scoring config check (bonus=100) between Optimization Backtracking and B&B
test('Q13 Optimization BT and B&B agree on identical board & scoring config with bonus=100', () => {
  const report = runBenchmark({
    datasetId: 'small-exact',
    runsPerBoard: 5,
    scoring: BONUS_100,
  });
  assert.equal(report.scoring.completionBonus, 100);
  for (const row of report.experimentB.rows) {
    assert.equal(row.scoresMatch, true, `Exp B bonus=100 mismatch on ${row.boardName}`);
    assert.equal(row.optimizationBacktracking.finalScore, row.branchAndBound.finalScore);
    assert.equal(row.optimizationBacktracking.optimalityGuaranteed, true);
    assert.equal(row.branchAndBound.optimalityGuaranteed, true);
  }
});

console.log(`\nTotal passed: ${passed}`);
