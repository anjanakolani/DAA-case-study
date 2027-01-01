import { ScoringConfig, TestCaseResult } from '../shared/types.ts';
import { solveBacktracking } from './backtracking.ts';
import { solveBranchAndBound } from './branchBound.ts';
import { isBoardEmpty } from './board.ts';
import { findValidGroups } from './groupDetection.ts';
import { verifyMoveSequence } from './moveOperations.ts';
import { PRESET_PUZZLES } from './presets.ts';

interface PresetExpectation {
  expectClearable?: boolean;
  expectInitialMoves?: boolean;
  expectBacktracking?: boolean;
  expectUntruncatedTree?: boolean;
  expectBBBeatsBT?: boolean;
  expectZeroScore?: boolean;
}

const PRESET_EXPECTATIONS: Record<string, PresetExpectation> = {
  'multi-score-4x4': {
    expectClearable: true,
    expectInitialMoves: true,
    expectBBBeatsBT: true,
  },
  'dead-end-trap-4x4': {
    expectClearable: true,
    expectInitialMoves: true,
    expectBacktracking: true,
  },
  'tree-study-3x3': {
    expectClearable: true,
    expectInitialMoves: true,
    expectUntruncatedTree: true,
  },
  'clearable-5x4': {
    expectClearable: true,
    expectInitialMoves: true,
  },
  'no-valid-moves-3x3': {
    expectClearable: false,
    expectInitialMoves: false,
    expectZeroScore: true,
  },
  'unclearable-with-moves-3x3': {
    expectClearable: false,
    expectInitialMoves: true,
  },
  'larger-5x5': {
    expectInitialMoves: true,
  },
};

/**
 * Runs both algorithms live on every preset test case using identical input boards,
 * independently replays every move sequence, and verifies expected puzzle properties.
 */
export function runTestSuite(scoring: ScoringConfig): TestCaseResult[] {
  return PRESET_PUZZLES.map((preset) => {
    const exp = PRESET_EXPECTATIONS[preset.id] ?? {};
    const initialGroups = findValidGroups(preset.board);

    const bt = solveBacktracking(preset.id, preset.name, preset.board, scoring, {
      nodeLimit: preset.rows * preset.cols >= 25 ? 2500 : 4000,
      maxEvents: 300,
      maxTreeNodes: 150,
      groupOrder: 'row-major',
    });

    const bb = solveBranchAndBound(preset.id, preset.name, preset.board, scoring, {
      nodeLimit: preset.rows * preset.cols >= 25 ? 3000 : 6000,
      maxEvents: 300,
      maxTreeNodes: 150,
      strategy: 'best-first',
    });

    const btVerify = verifyMoveSequence(preset.board, bt.moveSequence, scoring);
    const bbVerify = verifyMoveSequence(preset.board, bb.moveSequence, scoring);

    const btValid =
      btVerify.valid &&
      btVerify.recomputedScore === bt.finalScore &&
      (!bt.cleared || isBoardEmpty(btVerify.finalBoard));

    const bbValid =
      bbVerify.valid &&
      bbVerify.recomputedScore === bb.finalScore &&
      (!bb.cleared || isBoardEmpty(bbVerify.finalBoard));

    const initialMovesOk =
      exp.expectInitialMoves === undefined
        ? true
        : exp.expectInitialMoves
          ? initialGroups.length > 0
          : initialGroups.length === 0;

    const btClearPropOk =
      exp.expectClearable === undefined || bt.searchStatus === 'limit_reached'
        ? true
        : bt.cleared === exp.expectClearable;

    const btBacktrackPropOk =
      !exp.expectBacktracking || (bt.stats.deadEnds > 0 && bt.stats.backtracks > 0 && bt.cleared);

    const btTreePropOk = !exp.expectUntruncatedTree || !bt.tree.truncated;

    const btPassed =
      btValid && initialMovesOk && btClearPropOk && btBacktrackPropOk && btTreePropOk;

    // When both complete, Branch & Bound must never return a lower score than Backtracking
    const scoreAtLeastBT =
      !bb.optimalityGuaranteed || !bt.cleared || bb.finalScore >= bt.finalScore;

    const bbBeatsBtOk =
      !exp.expectBBBeatsBT ||
      !bb.optimalityGuaranteed ||
      !bt.cleared ||
      bb.finalScore > bt.finalScore;

    const bbZeroOk =
      !exp.expectZeroScore || !bb.optimalityGuaranteed || bb.finalScore === 0;

    const bbClearPropOk =
      exp.expectClearable === undefined || !bb.optimalityGuaranteed
        ? true
        : exp.expectClearable
          ? bb.optimalityGuaranteed && (bb.cleared || scoring.completionBonus === 0)
          : !bb.cleared;

    const bbPassed =
      bbValid && initialMovesOk && scoreAtLeastBT && bbBeatsBtOk && bbZeroOk && bbClearPropOk;

    const btIssues: string[] = [];
    if (!btValid) btIssues.push('move replay failed');
    if (!initialMovesOk) btIssues.push('unexpected initial move count');
    if (!btClearPropOk)
      btIssues.push(`expected cleared=${String(exp.expectClearable)}, got ${String(bt.cleared)}`);
    if (!btBacktrackPropOk) btIssues.push('expected dead-end recovery with backtracking');
    if (!btTreePropOk) btIssues.push('expected untruncated state space tree');

    const btNote =
      btIssues.length > 0
        ? `Property check failed: ${btIssues.join('; ')}.`
        : bt.cleared
          ? `Cleared in ${bt.movesCount} moves with verified score ${bt.finalScore}${
              bt.stats.backtracks > 0 ? ` (${bt.stats.deadEnds} dead ends, ${bt.stats.backtracks} backtracks)` : ''
            }.`
          : bt.searchStatus === 'limit_reached'
            ? `Search interrupted at node limit (${bt.stats.nodeLimit}) after ${bt.stats.nodesExplored} nodes; solvability unproven.`
            : `Proven unclearable (${bt.stats.deadEnds} dead end${bt.stats.deadEnds === 1 ? '' : 's'}).`;

    const bbIssues: string[] = [];
    if (!bbValid) bbIssues.push('move replay failed');
    if (!initialMovesOk) bbIssues.push('unexpected initial move count');
    if (!scoreAtLeastBT) bbIssues.push('score below BT solution');
    if (!bbBeatsBtOk) bbIssues.push('expected B&B best terminal score strictly above BT');
    if (!bbZeroOk) bbIssues.push('expected optimal terminal score 0');
    if (!bbClearPropOk) bbIssues.push('unexpected clearability outcome');

    const bbNote =
      bbIssues.length > 0
        ? `Property check failed: ${bbIssues.join('; ')}.`
        : bb.optimalityGuaranteed
          ? `Proven optimal best terminal score ${bb.finalScore} (${
              bb.cleared ? 'empty board (cleared)' : 'non-empty terminal board'
            }). Pruned ${bb.stats.nodesPruned}.`
          : `Search interrupted at node limit (${bb.stats.nodeLimit}); best terminal score found so far ${bb.finalScore} (optimality NOT guaranteed).`;

    return {
      id: preset.id,
      name: preset.name,
      category: preset.category,
      description: preset.description,
      initialBoard: preset.board,
      rows: preset.rows,
      cols: preset.cols,
      numColours: preset.numColours,
      scoring: { ...scoring },
      backtracking: {
        cleared: bt.cleared,
        score: bt.finalScore,
        moves: bt.movesCount,
        nodesExplored: bt.stats.nodesExplored,
        deadEnds: bt.stats.deadEnds,
        backtracks: bt.stats.backtracks,
        timeMs: bt.stats.executionTimeMs,
        validMovesVerified: btValid,
        passed: btPassed,
        note: btNote,
      },
      branchBound: {
        cleared: bb.cleared,
        score: bb.finalScore,
        moves: bb.movesCount,
        nodesExplored: bb.stats.nodesExplored,
        nodesPruned: bb.stats.nodesPruned,
        timeMs: bb.stats.executionTimeMs,
        optimalityGuaranteed: bb.optimalityGuaranteed,
        scoreAtLeastBT,
        validMovesVerified: bbValid,
        passed: bbPassed,
        note: bbNote,
      },
    };
  });
}
