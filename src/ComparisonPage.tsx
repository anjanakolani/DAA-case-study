import { useEffect, useState } from 'react';
import { Network, Play, Scale } from 'lucide-react';
import {
  BacktrackingOptimalResult,
  BacktrackingResult,
  BranchBoundResult,
  PuzzlePayload,
} from '../../shared/types.ts';
import { BoardGrid } from '../components/BoardGrid.tsx';
import { BenchmarkSection } from '../components/BenchmarkSection.tsx';
import { PageId } from '../components/AppShell.tsx';
import { api } from '../lib/api.ts';
import { formatMs, getTileStyle } from '../lib/colours.ts';

interface ComparisonPageProps {
  puzzle: PuzzlePayload;
  btResult: BacktrackingResult | null;
  bbResult: BranchBoundResult | null;
  loading: boolean;
  onRunBoth: () => Promise<void>;
  onNavigate: (page: PageId) => void;
}

interface BarDatum {
  label: string;
  bt: number;
  bb: number;
  unit?: string;
}

function CompareBarChart({ data }: { data: BarDatum[] }) {
  return (
    <div className="space-y-5">
      {data.map((d) => {
        const maxVal = Math.max(d.bt, d.bb, 1);
        const btPct = Math.max(2, Math.round((d.bt / maxVal) * 100));
        const bbPct = Math.max(2, Math.round((d.bb / maxVal) * 100));

        return (
          <div key={d.label} className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#172033]">{d.label}</span>
              <span className="font-mono text-[#64748B] tabular-nums">
                BT: {d.bt}
                {d.unit ? ` ${d.unit}` : ''} · B&amp;B: {d.bb}
                {d.unit ? ` ${d.unit}` : ''}
              </span>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-3">
                <span className="w-10 text-[11px] font-mono font-semibold text-[#2563EB] shrink-0">BT</span>
                <div className="flex-1 h-3 rounded bg-[#F1F5F9] border border-[#E2E8F0] overflow-hidden">
                  <div
                    className="h-full bg-[#2563EB] rounded transition-all duration-300"
                    style={{ width: `${d.bt === 0 ? 0 : btPct}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="w-10 text-[11px] font-mono font-semibold text-[#A16207] shrink-0">B&amp;B</span>
                <div className="flex-1 h-3 rounded bg-[#F1F5F9] border border-[#E2E8F0] overflow-hidden">
                  <div
                    className="h-full bg-[#CA8A04] rounded transition-all duration-300"
                    style={{ width: `${d.bb === 0 ? 0 : bbPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ComparisonPage({
  puzzle,
  btResult,
  bbResult,
  loading,
  onRunBoth,
  onNavigate,
}: ComparisonPageProps) {
  const hasBoth = Boolean(btResult && bbResult);
  const scoreDiff = hasBoth ? bbResult!.finalScore - btResult!.finalScore : 0;

  const [btOptResult, setBtOptResult] = useState<BacktrackingOptimalResult | null>(null);
  const [fairBbResult, setFairBbResult] = useState<BranchBoundResult | null>(null);
  const [fairLoading, setFairLoading] = useState(false);
  const [fairError, setFairError] = useState<string | null>(null);

  useEffect(() => {
    setBtOptResult(null);
    setFairBbResult(null);
    setFairError(null);
  }, [puzzle.id, puzzle.updatedAt]);

  const handleRunFairQ13 = async () => {
    setFairLoading(true);
    setFairError(null);
    try {
      const [optRes, bbRes] = await Promise.all([
        api.runBacktrackingOptimal({
          id: puzzle.id,
          name: puzzle.name,
          board: puzzle.board,
          scoring: puzzle.scoring,
          nodeLimit: 25000,
          groupOrder: 'row-major',
        }),
        api.runBranchBound({
          id: puzzle.id,
          name: puzzle.name,
          board: puzzle.board,
          scoring: puzzle.scoring,
          nodeLimit: 15000,
          strategy: 'best-first',
        }),
      ]);
      setBtOptResult(optRes);
      setFairBbResult(bbRes);
    } catch (err) {
      setFairError(err instanceof Error ? err.message : 'Fair Q13 comparison failed.');
    } finally {
      setFairLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#E2E8F0]">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#2563EB]">
            Controlled Evaluation
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#172033]">
            Algorithm Comparison
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Exact measured results running both algorithms against the same initial puzzle:{' '}
            <strong className="text-[#172033] font-semibold">{puzzle.name}</strong> ({puzzle.rows}×{puzzle.cols}, {puzzle.numColours} colours{puzzle.scoring.completionBonus > 0 ? `, +${puzzle.scoring.completionBonus} bonus` : ''}).
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={onRunBoth}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-medium shadow-xs transition-colors whitespace-nowrap"
        >
          <Play className="w-4 h-4" />
          {loading ? 'Running both…' : hasBoth ? 'Re-Run Comparison' : 'Run Both Algorithms'}
        </button>
      </header>

      {/* Objective Distinction Notice */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs text-sm text-[#475569] leading-relaxed">
        <strong className="text-[#172033] font-semibold">Methodological Note:</strong> Backtracking and Branch &amp; Bound solve{' '}
        <strong className="text-[#172033] font-medium">different objectives</strong>. Backtracking stops at the first valid board-clearing sequence (feasibility), while Branch &amp; Bound searches to maximize total game score (optimization) using an admissible upper bound. Lower runtime for Backtracking does not imply superiority on the optimization task.
      </section>

      {!hasBoth ? (
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-12 shadow-xs text-center space-y-5">
          <div className="flex justify-center">
            <BoardGrid board={puzzle.board} compact showCoordinates={false} />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-semibold text-[#172033]">
              Ready to Compare on {puzzle.name}
            </h2>
            <p className="text-sm text-[#64748B] max-w-md mx-auto">
              Execute both backend solvers on the exact board above to generate live measured metrics, charts, and side-by-side solution traces.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onRunBoth}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-medium transition-colors"
          >
            <Play className="w-4 h-4" />
            {loading ? 'Running…' : 'Execute Comparison'}
          </button>
        </div>
      ) : (
        <>
          {/* Headline Delta KPIs */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#FEFCE8] border border-[#FDE047] rounded-xl p-5 shadow-xs">
              <div className="text-xs font-medium text-[#854D0E]">Score Difference (B&amp;B − BT)</div>
              <div className="font-mono text-3xl font-semibold text-[#A16207] mt-1 tabular-nums">
                {scoreDiff > 0 ? `+${scoreDiff}` : scoreDiff}
              </div>
              <div className="text-xs text-[#854D0E] mt-1">
                {scoreDiff > 0
                  ? 'B&B found a higher-scoring sequence'
                  : 'Both achieved the same score'}
              </div>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
              <div className="text-xs font-medium text-[#64748B]">B&amp;B Pruned Branches</div>
              <div className="font-mono text-3xl font-semibold text-[#DC2626] mt-1 tabular-nums">
                {bbResult!.stats.nodesPruned}
              </div>
              <div className="text-xs text-[#64748B] mt-1 font-mono tabular-nums">
                {bbResult!.stats.pruningRatePct}% of generated candidates
              </div>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
              <div className="text-xs font-medium text-[#64748B]">BT Backtracks</div>
              <div className="font-mono text-3xl font-semibold text-[#D97706] mt-1 tabular-nums">
                {btResult!.stats.backtracks}
              </div>
              <div className="text-xs text-[#64748B] mt-1 font-mono tabular-nums">
                {btResult!.stats.deadEnds} dead end{btResult!.stats.deadEnds === 1 ? '' : 's'} hit
              </div>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
              <div className="text-xs font-medium text-[#64748B]">Optimality Status</div>
              <div
                className={`font-display text-xl font-semibold mt-2 ${
                  bbResult!.optimalityGuaranteed ? 'text-[#16A34A]' : 'text-[#D97706]'
                }`}
              >
                {bbResult!.optimalityGuaranteed ? 'Proven Optimal' : 'Cap Reached'}
              </div>
              <div className="text-xs text-[#64748B] mt-1">
                {bbResult!.optimalityGuaranteed
                  ? 'Full search space covered'
                  : `Stopped at ${bbResult!.stats.nodeLimit} nodes`}
              </div>
            </div>
          </section>

          {/* Separate Search / Trace / Tree Status Notices */}
          {(btResult!.searchStatus === 'limit_reached' ||
            bbResult!.searchStatus === 'limit_reached' ||
            btResult!.eventsTruncated ||
            bbResult!.eventsTruncated ||
            btResult!.tree.truncated ||
            bbResult!.tree.truncated) && (
            <section className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {(btResult!.searchStatus === 'limit_reached' || bbResult!.searchStatus === 'limit_reached') && (
                <div className="p-3.5 rounded-lg bg-[#FFFBEB] border border-[#FCD34D] text-[#92400E]">
                  <strong className="block font-semibold text-[#B45309]">Search Limit Reached</strong>
                  {btResult!.searchStatus === 'limit_reached' ? 'BT interrupted (solvability unproven). ' : ''}
                  {bbResult!.searchStatus === 'limit_reached' ? 'B&B interrupted (optimality NOT guaranteed).' : ''}
                </div>
              )}
              {(btResult!.eventsTruncated || bbResult!.eventsTruncated) && (
                <div className="p-3.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E40AF]">
                  <strong className="block font-semibold text-[#1D4ED8]">Execution Trace Truncated</strong>
                  {btResult!.eventsTruncated ? `BT trace capped (${btResult!.events.length} events). ` : ''}
                  {bbResult!.eventsTruncated ? `B&B trace capped (${bbResult!.events.length} events). ` : ''}
                  Final status events were preserved.
                </div>
              )}
              {(btResult!.tree.truncated || bbResult!.tree.truncated) && (
                <div className="p-3.5 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] text-[#5B21B6]">
                  <strong className="block font-semibold text-[#6D28D9]">State Tree Truncated</strong>
                  {btResult!.tree.truncated ? `BT tree capped (${btResult!.tree.nodes.length} nodes). ` : ''}
                  {bbResult!.tree.truncated ? `B&B tree capped (${bbResult!.tree.nodes.length} nodes).` : ''}
                </div>
              )}
            </section>
          )}

          {/* Metrics Table + Visual Bars */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-7 bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E2E8F0]">
                <h2 className="font-display text-lg font-semibold text-[#172033]">
                  Measured Performance Table
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs text-[#64748B]">
                      <th className="py-3 px-6 text-left font-semibold">Metric</th>
                      <th className="py-3 px-4 text-right font-semibold text-[#2563EB]">
                        Backtracking
                      </th>
                      <th className="py-3 px-6 text-right font-semibold text-[#A16207]">
                        Branch &amp; Bound
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] font-mono text-xs tabular-nums">
                    <tr>
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Objective</td>
                      <td className="py-3 px-4 text-right font-sans text-[#475569]">
                        One valid clear
                      </td>
                      <td className="py-3 px-6 text-right font-sans text-[#475569]">
                        Maximum score
                      </td>
                    </tr>
                    <tr className="bg-[#F8FAFC]/50">
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Best terminal score</td>
                      <td className="py-3 px-4 text-right text-[#172033] font-semibold">
                        {btResult!.finalScore}
                      </td>
                      <td className="py-3 px-6 text-right text-[#A16207] font-semibold">
                        {bbResult!.finalScore}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Final board status</td>
                      <td className="py-3 px-4 text-right font-sans text-[#475569]">
                        {btResult!.cleared
                          ? 'Empty (cleared)'
                          : btResult!.searchStatus === 'limit_reached'
                            ? 'Interrupted (unproven)'
                            : 'Non-empty (no clear path)'}
                      </td>
                      <td className="py-3 px-6 text-right font-sans text-[#475569]">
                        {bbResult!.cleared
                          ? 'Empty (cleared)'
                          : `Non-empty (${bbResult!.finalBoard.flat().filter((v) => v > 0).length} tiles left)`}
                      </td>
                    </tr>
                    <tr className="bg-[#F8FAFC]/50">
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Number of moves</td>
                      <td className="py-3 px-4 text-right text-[#172033]">
                        {btResult!.movesCount}
                      </td>
                      <td className="py-3 px-6 text-right text-[#172033]">
                        {bbResult!.movesCount}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Nodes explored</td>
                      <td className="py-3 px-4 text-right text-[#172033]">
                        {btResult!.stats.nodesExplored}
                      </td>
                      <td className="py-3 px-6 text-right text-[#172033]">
                        {bbResult!.stats.nodesExplored}
                      </td>
                    </tr>
                    <tr className="bg-[#F8FAFC]/50">
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Nodes expanded</td>
                      <td className="py-3 px-4 text-right text-[#475569]">
                        {btResult!.stats.nodesExplored - btResult!.stats.deadEnds}
                      </td>
                      <td className="py-3 px-6 text-right text-[#7C3AED] font-semibold">
                        {bbResult!.stats.nodesExpanded}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Nodes pruned</td>
                      <td className="py-3 px-4 text-right text-[#94A3B8]">N/A (0)</td>
                      <td className="py-3 px-6 text-right text-[#DC2626] font-semibold">
                        {bbResult!.stats.nodesPruned}
                      </td>
                    </tr>
                    <tr className="bg-[#F8FAFC]/50">
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Duplicate states skipped</td>
                      <td className="py-3 px-4 text-right text-[#475569]">
                        {btResult!.stats.duplicateStatesSkipped}
                      </td>
                      <td className="py-3 px-6 text-right text-[#475569]">
                        {bbResult!.stats.duplicateStatesSkipped}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Dead ends / Backtracks</td>
                      <td className="py-3 px-4 text-right text-[#D97706] font-semibold">
                        {btResult!.stats.deadEnds} / {btResult!.stats.backtracks}
                      </td>
                      <td className="py-3 px-6 text-right text-[#64748B]">
                        {bbResult!.stats.terminalStatesEvaluated} terminals
                      </td>
                    </tr>
                    <tr className="bg-[#F8FAFC]/50">
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Tree size (recorded)</td>
                      <td className="py-3 px-4 text-right text-[#475569]">
                        {btResult!.tree.nodes.length}
                      </td>
                      <td className="py-3 px-6 text-right text-[#475569]">
                        {bbResult!.tree.nodes.length}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-6 font-sans font-medium text-[#172033]">Execution time</td>
                      <td className="py-3 px-4 text-right text-[#172033]">
                        {formatMs(btResult!.stats.executionTimeMs)}
                      </td>
                      <td className="py-3 px-6 text-right text-[#172033]">
                        {formatMs(bbResult!.stats.executionTimeMs)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="xl:col-span-5 bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-xs space-y-5">
              <h2 className="font-display text-lg font-semibold text-[#172033]">
                Visual Metric Comparison
              </h2>
              <CompareBarChart
                data={[
                  {
                    label: 'Final Score',
                    bt: btResult!.finalScore,
                    bb: bbResult!.finalScore,
                    unit: 'pts',
                  },
                  {
                    label: 'Nodes Explored',
                    bt: btResult!.stats.nodesExplored,
                    bb: bbResult!.stats.nodesExplored,
                  },
                  {
                    label: 'Moves in Solution',
                    bt: btResult!.movesCount,
                    bb: bbResult!.movesCount,
                  },
                  {
                    label: 'Recorded Tree Nodes',
                    bt: btResult!.tree.nodes.length,
                    bb: bbResult!.tree.nodes.length,
                  },
                  {
                    label: 'Execution Time',
                    bt: btResult!.stats.executionTimeMs,
                    bb: bbResult!.stats.executionTimeMs,
                    unit: 'ms',
                  },
                ]}
              />

              {/* B&B Candidate Pruning Breakdown */}
              <div className="pt-4 border-t border-[#E2E8F0] space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#172033]">B&amp;B Candidate Breakdown</span>
                  <span className="font-mono text-[#64748B] tabular-nums">
                    {bbResult!.stats.pruningRatePct}% pruned
                  </span>
                </div>
                {(() => {
                  const explored = bbResult!.stats.nodesExplored;
                  const ubPruned = Math.max(
                    0,
                    bbResult!.stats.nodesPruned - bbResult!.stats.duplicateStatesSkipped
                  );
                  const dupPruned = bbResult!.stats.duplicateStatesSkipped;
                  const total = Math.max(1, explored + ubPruned + dupPruned);
                  return (
                    <>
                      <div className="h-3.5 rounded-md bg-[#F1F5F9] border border-[#E2E8F0] overflow-hidden flex">
                        <div
                          className="h-full bg-[#7C3AED]"
                          style={{ width: `${(explored / total) * 100}%` }}
                        />
                        <div
                          className="h-full bg-[#DC2626]"
                          style={{ width: `${(ubPruned / total) * 100}%` }}
                        />
                        <div
                          className="h-full bg-[#D97706]"
                          style={{ width: `${(dupPruned / total) * 100}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-[#475569] tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm bg-[#7C3AED]" aria-hidden="true" />
                          Explored: {explored}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm bg-[#DC2626]" aria-hidden="true" />
                          UB Pruned: {ubPruned}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm bg-[#D97706]" aria-hidden="true" />
                          Duplicates: {dupPruned}
                        </span>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          </section>

          {/* Final Boards & Move Sequences Side by Side */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-[#172033]">
                    First Valid Solution (Backtracking)
                  </h3>
                  <span className="font-mono text-xs font-semibold text-[#2563EB] tabular-nums">
                    {btResult!.movesCount} moves · {btResult!.finalScore} pts
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('tree')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                >
                  <Network className="w-3.5 h-3.5" />
                  Inspect tree
                </button>
              </div>
              <div className="flex justify-center">
                <BoardGrid
                  board={btResult!.finalBoard}
                  compact
                  showCoordinates
                  emptyMessage="Cleared"
                />
              </div>
              {btResult!.moveSequence.length > 0 && (
                <div className="pt-3 border-t border-[#E2E8F0] space-y-1.5 text-xs font-mono text-[#475569] tabular-nums">
                  {btResult!.moveSequence.map((m) => (
                    <div key={m.moveNumber} className="flex justify-between gap-2">
                      <span>
                        #{m.moveNumber} {getTileStyle(m.colour).name} ({m.size} tiles)
                      </span>
                      <span className="text-[#2563EB] font-semibold">
                        +{m.moveScore} → {m.totalScoreAfter}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-[#FDE047] rounded-xl p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-[#172033]">
                    {bbResult!.optimalityGuaranteed
                      ? 'Optimal Best Terminal Solution (Branch & Bound)'
                      : 'Best Terminal Found So Far (Branch & Bound — Unproven)'}
                  </h3>
                  <span className="font-mono text-xs font-semibold text-[#A16207] tabular-nums">
                    {bbResult!.movesCount} moves · {bbResult!.finalScore} pts
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('tree')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#A16207] hover:text-[#854D0E] transition-colors"
                >
                  <Network className="w-3.5 h-3.5" />
                  Inspect tree
                </button>
              </div>
              <div className="flex justify-center">
                <BoardGrid
                  board={bbResult!.finalBoard}
                  compact
                  showCoordinates
                  emptyMessage="Cleared (Optimal)"
                />
              </div>
              {bbResult!.moveSequence.length > 0 && (
                <div className="pt-3 border-t border-[#E2E8F0] space-y-1.5 text-xs font-mono text-[#475569] tabular-nums">
                  {bbResult!.moveSequence.map((m) => (
                    <div key={m.moveNumber} className="flex justify-between gap-2">
                      <span>
                        #{m.moveNumber} {getTileStyle(m.colour).name} ({m.size} tiles)
                      </span>
                      <span className="text-[#A16207] font-semibold">
                        +{m.moveScore} → {m.totalScoreAfter}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {/* Fair Q13 Active-Board Comparison: Optimization Backtracking vs Branch & Bound */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#D97706]">
              <Scale className="w-3.5 h-3.5" />
              Same-Objective Optimization Comparison (Q13)
            </div>
            <h2 className="font-display text-xl font-semibold text-[#172033]">
              Optimization Backtracking vs Branch &amp; Bound on {puzzle.name}
            </h2>
            <p className="text-xs text-[#475569] max-w-2xl">
              Both algorithms maximize the exact same terminal score using identical scoring rules, completion bonus (+{puzzle.scoring.completionBonus}), and terminal-state definitions. Optimization Backtracking uses <strong>no upper-bound pruning and no memoization</strong>.
            </p>
          </div>
          <button
            type="button"
            disabled={fairLoading}
            onClick={handleRunFairQ13}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Play className="w-4 h-4" />
            {fairLoading ? 'Running fair comparison…' : 'Run BT-Optimal vs B&B'}
          </button>
        </div>

        {fairError && (
          <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
            {fairError}
          </div>
        )}

        {btOptResult && fairBbResult && (
          <div className="overflow-x-auto border border-[#E2E8F0] rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B]">
                  <th className="py-2.5 px-4 text-left font-semibold">Metric (Identical Objective)</th>
                  <th className="py-2.5 px-4 text-right font-semibold text-[#D97706]">
                    Optimization Backtracking
                  </th>
                  <th className="py-2.5 px-4 text-right font-semibold text-[#7C3AED]">
                    Branch &amp; Bound (Best-First)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] font-mono tabular-nums">
                <tr>
                  <td className="py-2.5 px-4 font-sans font-medium text-[#172033]">Best terminal score</td>
                  <td className="py-2.5 px-4 text-right font-semibold text-[#172033]">{btOptResult.finalScore}</td>
                  <td className="py-2.5 px-4 text-right font-semibold text-[#A16207]">{fairBbResult.finalScore}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-sans font-medium text-[#172033]">Nodes explored</td>
                  <td className="py-2.5 px-4 text-right text-[#D97706] font-semibold">{btOptResult.stats.nodesExplored}</td>
                  <td className="py-2.5 px-4 text-right text-[#7C3AED] font-semibold">{fairBbResult.stats.nodesExplored}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-sans font-medium text-[#172033]">Nodes pruned (UB / dominance)</td>
                  <td className="py-2.5 px-4 text-right text-[#94A3B8]">0 (no pruning)</td>
                  <td className="py-2.5 px-4 text-right text-[#DC2626] font-semibold">{fairBbResult.stats.nodesPruned}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-sans font-medium text-[#172033]">Dead ends (non-empty terminals)</td>
                  <td className="py-2.5 px-4 text-right text-[#475569]">{btOptResult.stats.deadEnds}</td>
                  <td className="py-2.5 px-4 text-right text-[#475569]">{fairBbResult.stats.terminalStatesEvaluated} total terminals</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-sans font-medium text-[#172033]">Max search depth</td>
                  <td className="py-2.5 px-4 text-right text-[#172033]">{btOptResult.stats.maxDepth}</td>
                  <td className="py-2.5 px-4 text-right text-[#172033]">{fairBbResult.stats.maxDepth}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-sans font-medium text-[#172033]">Execution time</td>
                  <td className="py-2.5 px-4 text-right text-[#172033]">{formatMs(btOptResult.stats.executionTimeMs)}</td>
                  <td className="py-2.5 px-4 text-right text-[#172033]">{formatMs(fairBbResult.stats.executionTimeMs)}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-sans font-medium text-[#172033]">Search status</td>
                  <td className="py-2.5 px-4 text-right font-sans">
                    {btOptResult.optimalityGuaranteed ? (
                      <span className="text-[#166534] font-semibold">Completed (Optimal)</span>
                    ) : (
                      <span className="text-[#B45309] font-semibold">
                        Limit reached ({btOptResult.stats.nodeLimit})
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-sans">
                    {fairBbResult.optimalityGuaranteed ? (
                      <span className="text-[#166534] font-semibold">Completed (Optimal)</span>
                    ) : (
                      <span className="text-[#B45309] font-semibold">
                        Limit reached ({fairBbResult.stats.nodeLimit})
                      </span>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Automated Multi-Run Benchmark Suite & 4 SVG Graphs */}
      <BenchmarkSection activeScoring={puzzle.scoring} />
    </div>
  );
}
