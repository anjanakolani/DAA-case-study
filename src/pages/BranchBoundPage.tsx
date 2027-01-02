import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Network,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  BBNodeStatus,
  BranchBoundResult,
  PuzzlePayload,
} from '../../shared/types.ts';
import { BoardGrid } from '../components/BoardGrid.tsx';
import { StateTreeView } from '../components/StateTreeView.tsx';
import { PageId } from '../components/AppShell.tsx';
import { formatMs, getTileStyle } from '../lib/colours.ts';

interface BranchBoundPageProps {
  puzzle: PuzzlePayload;
  result: BranchBoundResult | null;
  loading: boolean;
  onRun: (options: {
    strategy: 'best-first' | 'dfs-ordered';
    nodeLimit: number;
  }) => Promise<BranchBoundResult | null>;
  onNavigate: (page: PageId) => void;
}

const BB_PSEUDOCODE_LINES: { text: string; tone?: 'bound' | 'prune' | 'goal' | 'heap' }[] = [
  { text: 'function solveBranchAndBound(initialBoard, scoring, strategy, nodeLimit):' },
  { text: '  rootUB = computeUpperBound(initialBoard, scoring)', tone: 'bound' },
  { text: '  frontier = strategy == "best-first" ? new BinaryMaxHeap() : new Stack()', tone: 'heap' },
  { text: '  expandedBest = new Map()                 // best score expanded per board', tone: 'prune' },
  { text: '  bestScore = -1; bestMoves = []; limitReached = false' },
  { text: '  frontier.push(rootFrame(board, g=0, UB=rootUB, est=rootUB))' },
  { text: '' },
  { text: '  while frontier is not empty:' },
  { text: '    if nodesExplored >= nodeLimit:' },
  { text: '      limitReached = true; break           // optimality NOT guaranteed' },
  { text: '    frame = frontier.pop()                 // O(log F) heap / O(1) stack', tone: 'heap' },
  { text: '' },
  { text: '    if bestScore >= 0 and frame.est <= bestScore:', tone: 'prune' },
  { text: '      prune(frame); continue               // deferred UB pruning', tone: 'prune' },
  { text: '' },
  { text: '    key = boardKey(frame.board)' },
  { text: '    if expandedBest[key] >= frame.g:', tone: 'prune' },
  { text: '      prune(frame); continue               // dominated duplicate state', tone: 'prune' },
  { text: '    expandedBest[key] = frame.g' },
  { text: '    nodesExplored += 1' },
  { text: '' },
  { text: '    groups = isBoardEmpty(board) ? [] : findValidGroups(board)' },
  { text: '    if isBoardEmpty(board) or groups is empty:', tone: 'goal' },
  { text: '      terminalScore = frame.g + (cleared ? completionBonus : 0)', tone: 'goal' },
  { text: '      if terminalScore > bestScore: update incumbent best', tone: 'goal' },
  { text: '      continue' },
  { text: '' },
  { text: '    nodesExpanded += 1; sort groups by moveScore desc' },
  { text: '    for each group g in groups:' },
  { text: '      nextBoard = applyMove(frame.board, g)' },
  { text: '      nextScore = frame.g + (|g| - 2)²' },
  { text: '      childUB = computeUpperBound(nextBoard, scoring)', tone: 'bound' },
  { text: '      if bestScore >= 0 and (nextScore + childUB) <= bestScore:', tone: 'prune' },
  { text: '        prune(child)                       // eager UB pruning', tone: 'prune' },
  { text: '      else if expandedBest[boardKey(nextBoard)] >= nextScore:', tone: 'prune' },
  { text: '        prune(child)                       // dominated duplicate', tone: 'prune' },
  { text: '      else:' },
  { text: '        frontier.push(childFrame)          // keep promising branch', tone: 'heap' },
  { text: '' },
  { text: '  return { bestScore, bestMoves, optimalityGuaranteed: !limitReached }', tone: 'goal' },
];

export function BranchBoundPage({
  puzzle,
  result,
  loading,
  onRun,
  onNavigate,
}: BranchBoundPageProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(380);
  const [strategy, setStrategy] = useState<'best-first' | 'dfs-ordered'>('best-first');
  const [nodeLimit, setNodeLimit] = useState(4000);
  const [showTreePreview, setShowTreePreview] = useState(true);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  const events = result?.events ?? [];
  const totalSteps = events.length;
  const currentEvent = totalSteps > 0 ? events[Math.min(stepIdx, totalSteps - 1)] : null;

  useEffect(() => {
    setStepIdx(0);
    setIsPlaying(false);
  }, [result]);

  useEffect(() => {
    if (!isPlaying || totalSteps === 0) return;
    if (stepIdx >= totalSteps - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStepIdx((prev) => Math.min(prev + 1, totalSteps - 1));
    }, speedMs);
    return () => window.clearTimeout(timer);
  }, [isPlaying, stepIdx, totalSteps, speedMs]);

  // Keep auto-scroll strictly inside the search log container (never jumps the page)
  useEffect(() => {
    const el = logContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 48) {
      el.scrollTop = el.scrollHeight;
    }
  }, [stepIdx]);

  const handleStart = async () => {
    const res = await onRun({ strategy, nodeLimit });
    if (res && res.events.length > 0) {
      setStepIdx(0);
      setIsPlaying(true);
    }
  };

  const liveTreeState = useMemo(() => {
    if (!result || stepIdx >= totalSteps - 1) {
      return { statuses: undefined, visible: null, activeId: null };
    }
    const statuses: Record<number, BBNodeStatus> = {};
    const visible = new Set<number>([result.tree.rootId]);
    for (let i = 0; i <= stepIdx; i++) {
      const e = events[i];
      visible.add(e.nodeId);
      if (e.nodeStatusUpdate) {
        for (const upd of e.nodeStatusUpdate) {
          visible.add(upd.nodeId);
          statuses[upd.nodeId] = upd.status as BBNodeStatus;
        }
      }
    }
    return {
      statuses,
      visible,
      activeId: currentEvent ? currentEvent.nodeId : null,
    };
  }, [result, stepIdx, totalSteps, events, currentEvent]);

  const visibleLogs = events.slice(0, Math.min(stepIdx + 1, totalSteps)).slice(-120);
  const atEnd = totalSteps > 0 && stepIdx >= totalSteps - 1;
  const progressPct = totalSteps > 1 ? Math.round((stepIdx / (totalSteps - 1)) * 100) : totalSteps === 1 ? 100 : 0;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#E2E8F0]">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#7C3AED]">
            Score-Maximizing Search with Admissible Pruning
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#172033]">
            Branch &amp; Bound Visualizer
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Maximizes the total configured game score using a proven admissible upper bound. Prunes any branch whose best possible score cannot exceed the current incumbent best.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('tree')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white hover:bg-[#F5F3FF] border border-[#CBD5E1] text-sm font-medium text-[#172033] shadow-xs transition-colors whitespace-nowrap"
        >
          <Network className="w-4 h-4 text-[#7C3AED]" />
          Open Full Tree View
        </button>
      </header>

      {/* Formula & Pruning Rule Banner */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
        <div className="lg:col-span-6 space-y-1.5">
          <div className="text-xs font-semibold text-[#64748B] uppercase tracking-wide">
            Admissible Upper Bound
          </div>
          <div className="font-mono text-xs sm:text-sm font-semibold text-[#172033] bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 rounded-lg">
            UB Total = Current Score + ∑<sub>c: count≥2</sub> (count(c) − 2)²
            {puzzle.scoring.completionBonus > 0
              ? ` + (${puzzle.scoring.completionBonus} if no isolated tile)`
              : ''}
          </div>
          <p className="text-xs text-[#64748B] leading-relaxed">
            Because <code className="font-mono">f(n) = (n − 2)²</code> is strictly superadditive, combining all remaining tiles of a colour into one hypothetical group never underestimates future points.
          </p>
        </div>

        <div className="lg:col-span-6 flex flex-col justify-center lg:border-l lg:border-[#E2E8F0] lg:pl-5 space-y-1.5">
          <div className="text-xs font-semibold text-[#991B1B] uppercase tracking-wide">
            Pruning Inequality
          </div>
          <div className="font-mono text-xs sm:text-sm font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#FCA5A5] px-3 py-2 rounded-lg">
            Current Score + Upper Bound of Remaining Board &lt;= Best Score Found
          </div>
          <p className="text-xs text-[#64748B]">
            Any node satisfying this condition cannot strictly improve the incumbent best terminal score, so its entire subtree is safely discarded.
          </p>
          {currentEvent && currentEvent.upperBound !== null && (
            <div className="font-mono text-xs text-[#475569] tabular-nums pt-0.5">
              Live check: {currentEvent.currentScore} + {currentEvent.upperBound} ={' '}
              <strong className="text-[#A16207]">{currentEvent.estimatedTotal}</strong>
              {' '}vs Best{' '}
              <strong className="text-[#172033]">
                {currentEvent.hasIncumbent ? currentEvent.bestScore : '—'}
              </strong>
            </div>
          )}
        </div>
      </section>

      {/* Controls */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleStart}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Play className="w-4 h-4" />
            {loading ? 'Optimizing…' : result ? 'Re-Run Search' : 'Start Search'}
          </button>

          <button
            type="button"
            disabled={totalSteps === 0}
            onClick={() => {
              if (atEnd) setStepIdx(0);
              setIsPlaying((p) => !p);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F5F3FF] hover:bg-[#EDE9FE] disabled:opacity-40 border border-[#DDD6FE] text-[#6D28D9] text-sm font-medium transition-colors whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {isPlaying ? 'Pause' : atEnd ? 'Replay' : 'Resume'}
          </button>

          <button
            type="button"
            disabled={totalSteps === 0 || stepIdx === 0}
            onClick={() => {
              setIsPlaying(false);
              setStepIdx((s) => Math.max(0, s - 1));
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white hover:bg-[#F1F5F9] disabled:opacity-40 border border-[#CBD5E1] text-[#172033] text-sm transition-colors whitespace-nowrap"
          >
            <ChevronLeft className="w-4 h-4" />
            Prev
          </button>

          <button
            type="button"
            disabled={totalSteps === 0 || atEnd}
            onClick={() => {
              setIsPlaying(false);
              setStepIdx((s) => Math.min(totalSteps - 1, s + 1));
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white hover:bg-[#F1F5F9] disabled:opacity-40 border border-[#CBD5E1] text-[#172033] text-sm transition-colors whitespace-nowrap"
          >
            Next Node
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={totalSteps === 0}
            onClick={() => {
              setIsPlaying(false);
              setStepIdx(0);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-[#F1F5F9] disabled:opacity-40 border border-[#CBD5E1] text-[#172033] text-sm transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs">
          <label className="inline-flex items-center gap-2 text-[#475569] font-medium">
            <span className="whitespace-nowrap">Strategy</span>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as 'best-first' | 'dfs-ordered')}
              className="px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#172033] text-xs focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            >
              <option value="best-first">Best-First (BinaryMaxHeap UB)</option>
              <option value="dfs-ordered">DFS (largest move first)</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-2 text-[#475569] font-medium">
            <span className="whitespace-nowrap">Node cap</span>
            <input
              type="number"
              min={100}
              max={20000}
              step={500}
              value={nodeLimit}
              onChange={(e) => setNodeLimit(Number(e.target.value) || 4000)}
              className="w-20 px-2 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#172033] font-mono text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            />
          </label>

          <label className="inline-flex items-center gap-2.5 text-[#475569] font-medium">
            <span className="whitespace-nowrap tabular-nums">Delay: {speedMs} ms</span>
            <input
              type="range"
              min={60}
              max={1000}
              step={20}
              value={speedMs}
              onChange={(e) => setSpeedMs(Number(e.target.value))}
              className="w-24 accent-[#7C3AED]"
            />
          </label>
        </div>
      </section>

      {/* Main Stage */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-6 bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-xs flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#172033]">
                Current Search-Node Board
              </h2>
              <p className="text-xs font-mono text-[#64748B] mt-0.5 tabular-nums">
                {totalSteps > 0
                  ? `${puzzle.name} · Step ${stepIdx + 1} / ${totalSteps} · Node #${currentEvent?.nodeId ?? 0} · Depth ${currentEvent?.depth ?? 0}`
                  : `${puzzle.name} · Ready to optimize`}
              </p>
            </div>
            {currentEvent && (
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded border whitespace-nowrap capitalize ${
                  currentEvent.type === 'new_best' || currentEvent.type === 'search_complete'
                    ? 'bg-[#FEF3C7] border-[#FACC15] text-[#854D0E]'
                    : currentEvent.type === 'prune'
                      ? 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
                      : currentEvent.type === 'promising'
                        ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#166534]'
                        : currentEvent.type === 'limit_reached'
                          ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                          : 'bg-[#EFF6FF] border-[#93C5FD] text-[#1D4ED8]'
                }`}
              >
                {currentEvent.type.replaceAll('_', ' ')}
              </span>
            )}
          </div>

          <div className="flex justify-center overflow-x-auto py-2">
            <BoardGrid
              board={currentEvent ? currentEvent.board : puzzle.board}
              highlightCells={currentEvent?.highlightCells ?? []}
              highlightTone={
                currentEvent?.type === 'prune'
                  ? 'invalid'
                  : currentEvent?.type === 'promising'
                    ? 'valid'
                    : 'select'
              }
              showCoordinates
              emptyMessage="Empty (Optimal Clear)"
            />
          </div>

          <div className="space-y-3 pt-4 border-t border-[#E2E8F0]">
            <p className="text-sm text-[#334155] min-h-[24px]">
              {currentEvent
                ? currentEvent.message
                : 'Click "Start Search" to run Branch and Bound on the backend and inspect every upper-bound calculation and pruning decision.'}
            </p>

            {/* Live Mathematical Upper-Bound & Pruning Breakdown */}
            {currentEvent && currentEvent.upperBound !== null && (
              <div
                className={`p-3.5 rounded-lg border text-xs space-y-2 ${
                  currentEvent.type === 'prune'
                    ? 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
                    : currentEvent.type === 'promising'
                      ? 'bg-[#F0FDF4] border-[#86EFAC] text-[#166534]'
                      : currentEvent.type === 'new_best' || currentEvent.type === 'search_complete'
                        ? 'bg-[#FEFCE8] border-[#FDE047] text-[#854D0E]'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#334155]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                  <span className="font-semibold">
                    {currentEvent.type === 'prune'
                      ? 'PRUNED — Branch Discarded'
                      : currentEvent.type === 'promising'
                        ? 'PROMISING — Kept in Frontier'
                        : currentEvent.type === 'new_best'
                          ? 'NEW INCUMBENT BEST'
                          : 'UPPER-BOUND CHECK'}
                  </span>
                  <span>
                    {currentEvent.currentScore} + {currentEvent.upperBound} ={' '}
                    <strong className="text-[#172033]">{currentEvent.estimatedTotal}</strong>
                    {currentEvent.hasIncumbent
                      ? ` vs Best ${currentEvent.bestScore}`
                      : ' (no incumbent yet)'}
                  </span>
                </div>

                {currentEvent.upperBoundBreakdown &&
                  Object.keys(currentEvent.upperBoundBreakdown).length > 0 && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
                      {Object.entries(currentEvent.upperBoundBreakdown).map(([colId, info]) => {
                        const ts = getTileStyle(Number(colId));
                        return (
                          <span key={colId}>
                            {ts.name} ({info.count}):{' '}
                            {info.count >= 2 ? `(${info.count}−2)²=${info.maxGroupScore}` : '0'}
                          </span>
                        );
                      })}
                      {(currentEvent.bonusUpperBound ?? 0) > 0 && (
                        <span className="font-semibold">
                          Bonus UB: +{currentEvent.bonusUpperBound}
                        </span>
                      )}
                    </div>
                  )}

                {currentEvent.prunedReason && (
                  <div className="text-[11px] leading-relaxed">
                    <strong>Why discarded:</strong> {currentEvent.prunedReason}
                  </div>
                )}
              </div>
            )}

            {totalSteps > 0 && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-mono text-[#64748B] tabular-nums">
                  <span>Search Progress: {progressPct}%</span>
                  <span>
                    Frontier: {currentEvent?.frontierSize ?? 0} node
                    {(currentEvent?.frontierSize ?? 0) === 1 ? '' : 's'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={totalSteps - 1}
                  value={stepIdx}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setStepIdx(Number(e.target.value));
                  }}
                  aria-label="Scrub search timeline"
                  className="w-full accent-[#7C3AED]"
                />
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Score Telemetry & Independently Scrollable Log */}
        <div className="xl:col-span-6 flex flex-col gap-6 min-w-0">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              {
                label: 'Current Score (g)',
                value: currentEvent ? currentEvent.currentScore : 0,
                color: 'text-[#172033]',
              },
              {
                label: 'Remaining UB (h)',
                value: currentEvent?.upperBound ?? result?.stats.initialUpperBound ?? '—',
                color: 'text-[#0D9488]',
              },
              {
                label: 'Best Terminal Score',
                value: currentEvent
                  ? currentEvent.hasIncumbent
                    ? currentEvent.bestScore
                    : '—'
                  : result?.finalScore ?? '—',
                color: 'text-[#A16207]',
              },
              {
                label: 'Expanded Nodes',
                value: currentEvent
                  ? currentEvent.nodesExpanded ?? currentEvent.nodesExplored
                  : result?.stats.nodesExpanded ?? 0,
                color: 'text-[#7C3AED]',
              },
              {
                label: 'Nodes Pruned',
                value: currentEvent ? currentEvent.nodesPruned : result?.stats.nodesPruned ?? 0,
                color: 'text-[#DC2626]',
              },
              {
                label: 'Execution Time',
                value: result ? formatMs(result.stats.executionTimeMs) : '—',
                color: 'text-[#172033]',
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-xs"
              >
                <div className="text-xs font-medium text-[#64748B]">{stat.label}</div>
                <div className={`font-mono text-2xl font-semibold mt-1 tabular-nums ${stat.color}`}>
                  {stat.value}
                </div>
              </div>
            ))}
          </div>

          <div className="flex-1 bg-white border border-[#E2E8F0] rounded-xl shadow-xs flex flex-col overflow-hidden min-h-[260px] max-h-[360px]">
            <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#172033]">Search Log</span>
              <span className="font-mono text-[#64748B] tabular-nums">
                {result
                  ? `${result.stats.pruningRatePct}% pruned · ${result.stats.duplicateStatesSkipped} dup`
                  : `${events.length} events`}
              </span>
            </div>
            <div
              ref={logContainerRef}
              className="flex-1 overflow-y-auto px-4 py-3 space-y-1.5 font-mono text-xs bg-[#F8FAFC]"
            >
              {visibleLogs.length === 0 ? (
                <p className="text-[#64748B] font-sans text-xs">
                  Upper-bound calculations, promising expansions, and pruned branches will stream here. Scroll freely anywhere on the page while animating.
                </p>
              ) : (
                visibleLogs.map((evt) => {
                  const tone =
                    evt.type === 'new_best' || evt.type === 'search_complete'
                      ? 'text-[#854D0E] font-semibold'
                      : evt.type === 'prune'
                        ? 'text-[#991B1B]'
                        : evt.type === 'promising'
                          ? 'text-[#166534]'
                          : evt.type === 'limit_reached'
                            ? 'text-[#92400E] font-semibold'
                            : 'text-[#334155]';
                  return (
                    <div
                      key={evt.stepIndex}
                      onClick={() => {
                        setIsPlaying(false);
                        setStepIdx(evt.stepIndex);
                      }}
                      className={`flex gap-3 py-1.5 px-2.5 rounded-md cursor-pointer transition-colors ${
                        evt.stepIndex === stepIdx
                          ? 'bg-[#EDE9FE] ring-1 ring-[#C4B5FD]'
                          : 'hover:bg-white'
                      }`}
                    >
                      <span className="text-[#94A3B8] shrink-0 tabular-nums w-9">
                        #{evt.stepIndex + 1}
                      </span>
                      <span className={tone}>{evt.message}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Final Optimal Result */}
      {result && (() => {
        const remainingTiles = result.finalBoard.flat().filter((v) => v > 0).length;
        return (
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-xs space-y-5">
            {/* Separate Search / Trace / Tree Status Notices */}
            {(result.searchStatus === 'limit_reached' || result.eventsTruncated || result.tree.truncated) && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                {result.searchStatus === 'limit_reached' && (
                  <div className="p-3.5 rounded-lg bg-[#FFFBEB] border border-[#FCD34D] text-[#92400E]">
                    <strong className="block font-semibold text-[#B45309]">Search Limit Reached</strong>
                    Interrupted at node limit ({result.stats.nodeLimit}). Optimality is NOT guaranteed for the best terminal score found so far.
                  </div>
                )}
                {result.eventsTruncated && (
                  <div className="p-3.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E40AF]">
                    <strong className="block font-semibold text-[#1D4ED8]">Execution Trace Truncated</strong>
                    Stored {result.events.length} trace events; the final status event was preserved.
                  </div>
                )}
                {result.tree.truncated && (
                  <div className="p-3.5 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] text-[#5B21B6]">
                    <strong className="block font-semibold text-[#6D28D9]">State Tree Truncated</strong>
                    Tree view stores up to {result.tree.nodes.length} nodes for browser readability; search continued beyond recorded tree nodes.
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#172033]">
                  {result.optimalityGuaranteed
                    ? 'Optimal Best Terminal Score Verified'
                    : 'Best Terminal Solution Found So Far (Optimality Not Guaranteed)'}
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  {result.cleared
                    ? 'Terminal state is an empty board (cleared)' +
                      (result.scoring.completionBonus > 0
                        ? ` with +${result.scoring.completionBonus} completion bonus included.`
                        : '.')
                    : `Terminal state is a non-empty board (${remainingTiles} tile${remainingTiles === 1 ? '' : 's'} remaining, no legal moves left; no completion bonus).`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-6 font-mono text-sm tabular-nums">
                <div>
                  <span className="text-[#64748B] text-xs block">Best Terminal Score</span>
                  <span className="text-[#A16207] font-semibold text-lg">{result.finalScore}</span>
                </div>
                <div>
                  <span className="text-[#64748B] text-xs block">Moves</span>
                  <span className="text-[#172033] font-semibold">{result.movesCount}</span>
                </div>
                <div>
                  <span className="text-[#64748B] text-xs block">Explored</span>
                  <span className="text-[#2563EB] font-semibold">{result.stats.nodesExplored}</span>
                </div>
                <div>
                  <span className="text-[#64748B] text-xs block">Pruned</span>
                  <span className="text-[#DC2626] font-semibold">
                    {result.stats.nodesPruned} ({result.stats.pruningRatePct}%)
                  </span>
                </div>
                <div>
                  <span className="text-[#64748B] text-xs block">Peak Frontier</span>
                  <span className="text-[#172033] font-semibold">{result.stats.frontierPeakSize}</span>
                </div>
                <div>
                  <span className="text-[#64748B] text-xs block">State Map</span>
                  <span className="text-[#172033] font-semibold">{result.stats.statesCached}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-start gap-6">
              <div className="shrink-0 bg-[#FEFCE8] border border-[#FDE047] rounded-lg p-3.5 space-y-2">
                <div className="text-xs font-semibold text-[#854D0E]">
                  Best Terminal Board
                </div>
                <BoardGrid
                  board={result.finalBoard}
                  compact
                  showCoordinates
                  emptyMessage="Empty (Cleared)"
                />
                <div className="text-[11px] font-mono text-[#854D0E] tabular-nums">
                  {result.cleared ? '0 tiles remaining' : `${remainingTiles} tile${remainingTiles === 1 ? '' : 's'} remaining`}
                </div>
              </div>

              {result.moveSequence.length > 0 && (
                <div className="flex-1 min-w-0 flex gap-4 overflow-x-auto pb-2">
                  {result.moveSequence.map((move) => {
                    const ts = getTileStyle(move.colour);
                    return (
                      <div
                        key={move.moveNumber}
                        className="shrink-0 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-3 text-xs font-mono tabular-nums">
                          <span className="text-[#172033] font-semibold">Move {move.moveNumber}</span>
                          <span className="text-[#A16207] font-semibold">+{move.moveScore}</span>
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          {ts.name} ({ts.shortLabel}) · {move.size} tiles
                        </div>
                        <BoardGrid
                          board={move.boardAfter}
                          compact
                          showCoordinates={false}
                          emptyMessage="Cleared"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        );
      })()}

      {/* Embedded Tree */}
      {result && result.tree.nodes.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#172033]">
                Branch &amp; Bound State Space Tree
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Click any node to inspect its exact upper-bound breakdown and pruning decision. Drag or scroll inside the canvas to inspect.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTreePreview((v) => !v)}
              className="text-xs font-medium text-[#7C3AED] hover:text-[#6D28D9] underline underline-offset-4"
            >
              {showTreePreview ? 'Hide tree' : 'Show tree'}
            </button>
          </div>
          {showTreePreview && (
            <StateTreeView
              mode="branch-bound"
              nodes={result.tree.nodes}
              rootId={result.tree.rootId}
              bestPathNodeIds={result.tree.bestPathNodeIds}
              truncated={result.tree.truncated}
              liveStatuses={liveTreeState.statuses}
              visibleNodeIds={liveTreeState.visible}
              activeNodeId={liveTreeState.activeId}
              heightClass="h-[580px]"
            />
          )}
        </section>
      )}

      {/* Collapsible Branch & Bound Pseudocode & Complexity Analysis */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden">
        <button
          type="button"
          aria-expanded={showAnalysis}
          onClick={() => setShowAnalysis((v) => !v)}
          className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F8FAFC] transition-colors"
        >
          <div className="flex items-center gap-3">
            <Code2 className="w-5 h-5 text-[#7C3AED] shrink-0" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#172033]">
                Branch &amp; Bound Pseudocode &amp; Complexity Analysis
              </h2>
              <p className="text-xs text-[#64748B]">
                Matches the live solver in server/branchBound.ts using BinaryMaxHeap for best-first and expandedBest dominance caching.
              </p>
            </div>
          </div>
          {showAnalysis ? (
            <ChevronDown className="w-5 h-5 text-[#64748B] shrink-0" />
          ) : (
            <ChevronRight className="w-5 h-5 text-[#64748B] shrink-0" />
          )}
        </button>

        {showAnalysis && (
          <div className="px-6 pb-6 pt-2 border-t border-[#E2E8F0] space-y-6">
            {/* Pseudocode Block */}
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] overflow-x-auto">
              <pre className="p-4 text-xs font-mono leading-relaxed text-[#172033] min-w-[640px]">
                {BB_PSEUDOCODE_LINES.map((line, i) => {
                  const rowCls =
                    line.tone === 'goal'
                      ? 'bg-[#FEFCE8] text-[#854D0E]'
                      : line.tone === 'prune'
                        ? 'bg-[#FEF2F2] text-[#991B1B]'
                        : line.tone === 'heap'
                          ? 'bg-[#F5F3FF] text-[#5B21B6]'
                          : line.tone === 'bound'
                            ? 'bg-[#EFF6FF] text-[#1E3A8A]'
                            : '';
                  return (
                    <div key={i} className={`flex px-2 -mx-2 rounded ${rowCls}`}>
                      <span className="w-7 text-right mr-4 text-[#94A3B8] select-none tabular-nums shrink-0">
                        {i + 1}
                      </span>
                      <span className="whitespace-pre">{line.text || ' '}</span>
                    </div>
                  );
                })}
              </pre>
            </div>

            {/* Key Parts Breakdown */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] space-y-1">
                <div className="font-semibold text-[#1D4ED8]">Admissible Upper Bound</div>
                <p className="text-[#1E3A8A] leading-relaxed">
                  Counts tiles per colour: <code>∑(count−2)²</code> plus <code>completionBonus</code> if no colour has an isolated single tile.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] space-y-1">
                <div className="font-semibold text-[#6D28D9]">Frontier Selection</div>
                <p className="text-[#5B21B6] leading-relaxed">
                  <code>best-first</code> uses a <strong>BinaryMaxHeap</strong> (<code>O(log F)</code> push/pop) ordered by highest <code>g + UB</code>. <code>dfs-ordered</code> uses a LIFO stack (<code>O(1)</code>).
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] space-y-1">
                <div className="font-semibold text-[#991B1B]">Pruning &amp; Dominance</div>
                <p className="text-[#7F1D1D] leading-relaxed">
                  Discards nodes when <code>g + UB &lt;= bestScore</code> (both eagerly and on pop) or when <code>expandedBest[board] &gt;= g</code>.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#FEFCE8] border border-[#FDE047] space-y-1">
                <div className="font-semibold text-[#854D0E]">Optimality Proof</div>
                <p className="text-[#713F12] leading-relaxed">
                  Because <code>(a+b−2)² &gt; (a−2)² + (b−2)²</code> for <code>a,b ≥ 2</code>, UB never underestimates. If the loop ends with <code>!limitReached</code>, the incumbent is proven optimal.
                </p>
              </div>
            </div>

            {/* Symbols & Complexity */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                <h3 className="font-semibold text-[#172033]">Symbol Definitions</h3>
                <ul className="space-y-1 text-[#475569] font-mono">
                  <li><strong className="text-[#172033]">N = R · C</strong> — total board cells (rows × columns)</li>
                  <li><strong className="text-[#172033]">G</strong> — max valid connected groups at a state</li>
                  <li><strong className="text-[#172033]">D</strong> — max search depth (≤ N / 2)</li>
                  <li><strong className="text-[#172033]">F</strong> — frontier size (BinaryMaxHeap or DFS stack)</li>
                  <li><strong className="text-[#172033]">E</strong> — total expanded states (≤ nodeLimit)</li>
                </ul>
              </div>

              <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                <h3 className="font-semibold text-[#172033]">Time &amp; Space Complexity</h3>
                <p className="text-[#475569] leading-relaxed">
                  <strong className="text-[#172033]">Frontier ops:</strong>{' '}
                  <code>best-first</code> uses a <strong>BinaryMaxHeap</strong> (<code className="font-mono text-[#6D28D9]">O(log F)</code> push/pop, not a linear scan);{' '}
                  <code>dfs-ordered</code> uses a LIFO stack (<code className="font-mono text-[#6D28D9]">O(1)</code>).
                </p>
                <p className="text-[#475569] leading-relaxed">
                  <strong className="text-[#172033]">Worst-case time:</strong>{' '}
                  <code className="font-mono text-[#6D28D9]">O(E · (log F + G·(R·C + log F) + G log G))</code> for best-first — exponential in <code>D</code> without pruning, sharply reduced by UB &amp; dominance checks.
                </p>
                <p className="text-[#475569] leading-relaxed">
                  <strong className="text-[#172033]">Space:</strong>{' '}
                  <code className="font-mono text-[#6D28D9]">O(F·R·C + |expandedBest|·R·C + events + treeNodes)</code> covering frontier frames, state dominance map, and bounded visualization buffers.
                </p>
              </div>
            </div>

            {/* Theoretical Justification & References */}
            <div className="p-4 rounded-lg bg-[#F5F3FF]/70 border border-[#DDD6FE] text-xs space-y-1.5 text-[#4C1D95]">
              <div className="font-semibold text-[#6D28D9]">Pruning Justification &amp; Textbook References</div>
              <p className="leading-relaxed">
                Because the upper bound never underestimates the best possible completion score from a partial state (admissibility), discarding any node where <code>currentScore + UB(remainingBoard) &lt;= bestScore</code> cannot eliminate any strictly better feasible solution. This preserves exact global optimality whenever the search terminates with <code>!limitReached</code>.
              </p>
              <p className="text-[11px] text-[#5B21B6]">
                References: E. Horowitz, S. Sahni &amp; S. Rajasekaran, <em>Fundamentals of Computer Algorithms</em> (2nd ed., 2008), Ch. 8 (Branch-and-Bound); A. Levitin, <em>Introduction to the Design and Analysis of Algorithms</em> (3rd ed., 2012), Ch. 12 §12.2 (Branch-and-Bound); T. H. Cormen et al., <em>Introduction to Algorithms</em> (4th ed., MIT Press, 2022), Ch. 6 (Binary heaps &amp; priority queues).
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
