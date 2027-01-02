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
  BacktrackingResult,
  BTNodeStatus,
  PuzzlePayload,
} from '../../shared/types.ts';
import { BoardGrid } from '../components/BoardGrid.tsx';
import { StateTreeView } from '../components/StateTreeView.tsx';
import { PageId } from '../components/AppShell.tsx';
import { formatMs, getTileStyle } from '../lib/colours.ts';

interface BacktrackingPageProps {
  puzzle: PuzzlePayload;
  result: BacktrackingResult | null;
  loading: boolean;
  onRun: (options: {
    groupOrder: 'row-major' | 'largest-first';
    nodeLimit: number;
  }) => Promise<BacktrackingResult | null>;
  onNavigate: (page: PageId) => void;
}

const BT_PSEUDOCODE_LINES: { text: string; tone?: 'key' | 'goal' | 'memo' | 'backtrack' }[] = [
  { text: 'function solveBacktracking(initialBoard, scoring, nodeLimit):' },
  { text: '  failedStates = new Set()                 // memoize proven-unsolvable boards', tone: 'memo' },
  { text: '  nodesExplored = 0; limitReached = false' },
  { text: '  return dfs(initialBoard, depth = 0, currentScore = 0)' },
  { text: '' },
  { text: 'function dfs(board, depth, currentScore):' },
  { text: '  if nodesExplored >= nodeLimit:', tone: 'key' },
  { text: '    limitReached = true; return false      // search interrupted (unproven)', tone: 'key' },
  { text: '  nodesExplored += 1' },
  { text: '' },
  { text: '  if isBoardEmpty(board):                  // base case: board cleared', tone: 'goal' },
  { text: '    finalScore = currentScore + completionBonus', tone: 'goal' },
  { text: '    return true                            // stop on FIRST valid solution', tone: 'goal' },
  { text: '' },
  { text: '  key = boardKey(board)' },
  { text: '  if key in failedStates: return false     // skip known unsolvable state', tone: 'memo' },
  { text: '' },
  { text: '  groups = findValidGroups(board)          // 4-directional BFS, size >= 2', tone: 'key' },
  { text: '  order groups (row-major or largest-first)' },
  { text: '  if groups is empty: return false         // dead end: stranded tiles', tone: 'backtrack' },
  { text: '' },
  { text: '  for each group g in groups:' },
  { text: '    nextBoard = applyMove(board, g)        // remove, gravity, shift cols left' },
  { text: '    nextScore = currentScore + (|g| - 2)²' },
  { text: '    push g onto moveStack' },
  { text: '    if dfs(nextBoard, depth + 1, nextScore) == true:', tone: 'goal' },
  { text: '      return true                          // propagate success upward', tone: 'goal' },
  { text: '    pop g from moveStack                   // backtrack & restore state', tone: 'backtrack' },
  { text: '    if limitReached: return false' },
  { text: '' },
  { text: '  if not limitReached:', tone: 'memo' },
  { text: '    failedStates.add(key)                  // mark board unsolvable', tone: 'memo' },
  { text: '  return false' },
];

export function BacktrackingPage({
  puzzle,
  result,
  loading,
  onRun,
  onNavigate,
}: BacktrackingPageProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(420);
  const [groupOrder, setGroupOrder] = useState<'row-major' | 'largest-first'>('row-major');
  const [nodeLimit, setNodeLimit] = useState(2500);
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

  // Keep auto-scroll strictly inside the execution log container (never jumps the page)
  useEffect(() => {
    const el = logContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 48) {
      el.scrollTop = el.scrollHeight;
    }
  }, [stepIdx]);

  const handleStartSearch = async () => {
    const res = await onRun({ groupOrder, nodeLimit });
    if (res && res.events.length > 0) {
      setStepIdx(0);
      setIsPlaying(true);
    }
  };

  const handleReset = () => {
    setIsPlaying(false);
    setStepIdx(0);
  };

  // Compute live node statuses up to stepIdx for real-time tree animation
  const liveTreeState = useMemo(() => {
    if (!result || stepIdx >= totalSteps - 1) {
      return { statuses: undefined, visible: null, activeId: null };
    }
    const statuses: Record<number, BTNodeStatus> = {};
    const visible = new Set<number>([result.tree.rootId]);
    for (let i = 0; i <= stepIdx; i++) {
      const e = events[i];
      visible.add(e.nodeId);
      if (e.nodeStatusUpdate) {
        for (const upd of e.nodeStatusUpdate) {
          visible.add(upd.nodeId);
          statuses[upd.nodeId] = upd.status as BTNodeStatus;
        }
      }
    }
    return {
      statuses,
      visible,
      activeId: currentEvent ? currentEvent.nodeId : null,
    };
  }, [result, stepIdx, totalSteps, events, currentEvent]);

  const highlightTone =
    currentEvent?.type === 'remove_group'
      ? 'remove'
      : currentEvent?.type === 'backtrack'
        ? 'backtrack'
        : currentEvent?.type === 'dead_end' || currentEvent?.type === 'no_solution'
          ? 'invalid'
          : currentEvent?.type === 'solution_found'
            ? 'valid'
            : 'select';

  const phaseLabel = (() => {
    switch (currentEvent?.type) {
      case 'select_move':
        return '1. Highlighting valid group';
      case 'try_alternative':
        return 'Trying alternative group';
      case 'remove_group':
        return '2. Removing selected group';
      case 'board_updated':
        return '3. Gravity & column shift';
      case 'dead_end':
        return 'Dead end reached';
      case 'backtrack':
        return 'Backtracking to parent state';
      case 'duplicate_skipped':
        return 'Skipped proven unsolvable state';
      case 'solution_found':
        return 'Solution path found';
      case 'no_solution':
        return 'No clearing solution exists';
      case 'search_groups':
        return 'Scanning valid groups (BFS)';
      case 'limit_reached':
        return 'Search interrupted (node cap)';
      default:
        return currentEvent ? currentEvent.type.replaceAll('_', ' ') : 'Ready';
    }
  })();

  const visibleLogs = events.slice(0, Math.min(stepIdx + 1, totalSteps)).slice(-120);
  const atEnd = totalSteps > 0 && stepIdx >= totalSteps - 1;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#E2E8F0]">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#2563EB]">
            Recursive Depth-First Search
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#172033]">
            Backtracking Visualizer
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Finds <strong className="text-[#172033] font-semibold">one valid sequence</strong> that clears the entire board. Stops on the first empty board and does not guarantee maximum score.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('tree')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white hover:bg-[#EFF6FF] border border-[#CBD5E1] text-sm font-medium text-[#172033] shadow-xs transition-colors whitespace-nowrap"
        >
          <Network className="w-4 h-4 text-[#2563EB]" />
          Open Full Tree View
        </button>
      </header>

      {/* Run Settings & Playback Controls */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleStartSearch}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Play className="w-4 h-4" />
            {loading ? 'Solving…' : result ? 'Re-Run Search' : 'Start Backtracking'}
          </button>

          <button
            type="button"
            disabled={totalSteps === 0}
            onClick={() => {
              if (atEnd) setStepIdx(0);
              setIsPlaying((p) => !p);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] disabled:opacity-40 border border-[#BFDBFE] text-[#1D4ED8] text-sm font-medium transition-colors whitespace-nowrap"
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
            aria-label="Previous step"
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
            aria-label="Next step"
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white hover:bg-[#F1F5F9] disabled:opacity-40 border border-[#CBD5E1] text-[#172033] text-sm transition-colors whitespace-nowrap"
          >
            Next
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={totalSteps === 0}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-[#F1F5F9] disabled:opacity-40 border border-[#CBD5E1] text-[#172033] text-sm transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs">
          <label className="inline-flex items-center gap-2 text-[#475569] font-medium">
            <span className="whitespace-nowrap">Group order</span>
            <select
              value={groupOrder}
              onChange={(e) => setGroupOrder(e.target.value as 'row-major' | 'largest-first')}
              className="px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#172033] text-xs focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            >
              <option value="row-major">Row-major (top-left)</option>
              <option value="largest-first">Largest group first</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-2 text-[#475569] font-medium">
            <span className="whitespace-nowrap">Node cap</span>
            <input
              type="number"
              min={100}
              max={15000}
              step={250}
              value={nodeLimit}
              onChange={(e) => setNodeLimit(Number(e.target.value) || 2500)}
              className="w-20 px-2 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#172033] font-mono text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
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
              className="w-24 accent-[#2563EB]"
            />
          </label>
        </div>
      </section>

      {/* Main Two-Zone Simulation Stage */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Animated Puzzle Board */}
        <div className="xl:col-span-6 bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-xs flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#172033]">
                {puzzle.name}
              </h2>
              <p className="text-xs font-mono text-[#64748B] mt-0.5 tabular-nums">
                {totalSteps > 0
                  ? `Step ${stepIdx + 1} / ${totalSteps} · Node #${currentEvent?.nodeId ?? 0}`
                  : 'Ready to execute'}
              </p>
            </div>
            {currentEvent && (
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded border whitespace-nowrap ${
                  currentEvent.type === 'solution_found'
                    ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#166534]'
                    : currentEvent.type === 'dead_end' || currentEvent.type === 'no_solution' || currentEvent.type === 'remove_group'
                      ? 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
                      : currentEvent.type === 'backtrack' || currentEvent.type === 'duplicate_skipped' || currentEvent.type === 'limit_reached'
                        ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                        : 'bg-[#EFF6FF] border-[#93C5FD] text-[#1D4ED8]'
                }`}
              >
                {phaseLabel}
              </span>
            )}
          </div>

          <div className="flex justify-center overflow-x-auto py-2">
            <BoardGrid
              board={currentEvent ? currentEvent.board : puzzle.board}
              highlightCells={currentEvent?.highlightCells ?? []}
              highlightTone={highlightTone}
              animateSettle={currentEvent?.type === 'board_updated'}
              settleKey={currentEvent?.type === 'board_updated' ? `bt-${stepIdx}` : 'bt-static'}
              showCoordinates
              emptyMessage="Solution Found — Board Cleared"
            />
          </div>

          <div className="space-y-2.5 pt-4 border-t border-[#E2E8F0]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#64748B] tabular-nums">
              <span>
                Current Score:{' '}
                <strong className="text-[#172033]">{currentEvent?.currentScore ?? 0}</strong>
              </span>
              {currentEvent && currentEvent.removedCount > 0 && (
                <span className="text-[#16A34A] font-semibold">
                  Current Move: {currentEvent.removedCount} tiles · +{currentEvent.moveScore} pts
                </span>
              )}
              {currentEvent && (currentEvent.duplicateStatesSkipped ?? 0) > 0 && (
                <span className="text-[#D97706] font-semibold">
                  {currentEvent.duplicateStatesSkipped} duplicate skipped
                </span>
              )}
            </div>
            <p className="text-sm text-[#334155] min-h-[24px]">
              {currentEvent
                ? currentEvent.message
                : 'Click "Start Backtracking" to execute the solver on the backend and step through its recursive trace.'}
            </p>
            {totalSteps > 0 && (
              <input
                type="range"
                min={0}
                max={totalSteps - 1}
                value={stepIdx}
                onChange={(e) => {
                  setIsPlaying(false);
                  setStepIdx(Number(e.target.value));
                }}
                aria-label="Scrub execution timeline"
                className="w-full accent-[#2563EB]"
              />
            )}
          </div>
        </div>

        {/* Right: Live Stats & Independently Scrollable Execution Log */}
        <div className="xl:col-span-6 flex flex-col gap-6 min-w-0">
          {/* Statistics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              {
                label: 'Recursion Depth',
                value: currentEvent ? currentEvent.depth : 0,
                color: 'text-[#172033]',
              },
              {
                label: 'Nodes Explored',
                value: currentEvent ? currentEvent.nodesExplored : result?.stats.nodesExplored ?? 0,
                color: 'text-[#2563EB]',
              },
              {
                label: 'Groups Found',
                value: currentEvent
                  ? currentEvent.validGroupsCount
                  : result?.stats.validGroupsIdentified ?? 0,
                color: 'text-[#172033]',
              },
              {
                label: 'Dead Ends',
                value: currentEvent ? currentEvent.deadEnds : result?.stats.deadEnds ?? 0,
                color: 'text-[#DC2626]',
              },
              {
                label: 'Backtracks',
                value: currentEvent ? currentEvent.backtracks : result?.stats.backtracks ?? 0,
                color: 'text-[#D97706]',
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

          {/* Independently Scrollable Execution Log */}
          <div className="flex-1 bg-white border border-[#E2E8F0] rounded-xl shadow-xs flex flex-col overflow-hidden min-h-[260px] max-h-[360px]">
            <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#172033]">Execution Log</span>
              <span className="font-mono text-[#64748B] tabular-nums">
                {result?.eventsTruncated
                  ? `Trace truncated (${events.length} events shown, final status preserved)`
                  : `${events.length} events`}
              </span>
            </div>
            <div
              ref={logContainerRef}
              className="flex-1 overflow-y-auto px-4 py-3 space-y-1.5 font-mono text-xs bg-[#F8FAFC]"
            >
              {visibleLogs.length === 0 ? (
                <p className="text-[#64748B] font-sans text-xs">
                  Execution events will appear here after starting the Backtracking solver. Scroll freely anywhere on the page while animating.
                </p>
              ) : (
                visibleLogs.map((evt) => {
                  const tone =
                    evt.type === 'solution_found'
                      ? 'text-[#166534] font-semibold'
                      : evt.type === 'dead_end' || evt.type === 'no_solution'
                        ? 'text-[#991B1B]'
                        : evt.type === 'backtrack' || evt.type === 'limit_reached'
                          ? 'text-[#92400E]'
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
                          ? 'bg-[#DBEAFE] ring-1 ring-[#93C5FD]'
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

      {/* Final Solution Summary */}
      {result && (
        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-xs space-y-5">
          {/* Separate Search / Trace / Tree Status Notices */}
          {(result.searchStatus === 'limit_reached' || result.eventsTruncated || result.tree.truncated) && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {result.searchStatus === 'limit_reached' && (
                <div className="p-3.5 rounded-lg bg-[#FFFBEB] border border-[#FCD34D] text-[#92400E]">
                  <strong className="block font-semibold text-[#B45309]">Search Limit Reached</strong>
                  Interrupted at node limit ({result.stats.nodeLimit}). This does NOT prove the board is unsolvable.
                </div>
              )}
              {result.eventsTruncated && (
                <div className="p-3.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E40AF]">
                  <strong className="block font-semibold text-[#1D4ED8]">Execution Trace Truncated</strong>
                  Only {result.events.length} trace events were stored; the final status event was preserved.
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
                {result.cleared
                  ? 'Valid Board-Clearing Solution Found'
                  : result.searchStatus === 'limit_reached'
                    ? 'Search Interrupted at Node Limit — Solvability Unproven'
                    : 'No Valid Clearing Solution Exists (Proven)'}
              </h2>
              <p className="text-xs text-[#64748B] mt-1">
                {result.cleared
                  ? 'Backtracking stops after finding one valid clearing path (empty board) and does not claim global score optimality.'
                  : result.searchStatus === 'limit_reached'
                    ? `Stopped after exploring ${result.stats.nodesExplored} nodes (cap: ${result.stats.nodeLimit}). A valid clearing path may still exist.`
                    : `Exhaustively checked reachable states (${result.stats.deadEnds} dead end${result.stats.deadEnds === 1 ? '' : 's'}) and confirmed no empty-board solution exists.`}
              </p>
            </div>
            <div className="flex items-center gap-6 font-mono text-sm tabular-nums">
              <div>
                <span className="text-[#64748B] text-xs block">Moves</span>
                <span className="text-[#172033] font-semibold">{result.movesCount}</span>
              </div>
              <div>
                <span className="text-[#64748B] text-xs block">Score Found</span>
                <span className="text-[#16A34A] font-semibold">{result.finalScore}</span>
              </div>
            </div>
          </div>

          {result.moveSequence.length > 0 && (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {result.moveSequence.map((move) => {
                const ts = getTileStyle(move.colour);
                return (
                  <div
                    key={move.moveNumber}
                    className="shrink-0 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-3 text-xs font-mono tabular-nums">
                      <span className="text-[#172033] font-semibold">Move {move.moveNumber}</span>
                      <span className="text-[#16A34A] font-semibold">+{move.moveScore}</span>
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
        </section>
      )}

      {/* Embedded Live State Space Tree */}
      {result && result.tree.nodes.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#172033]">
                Backtracking State Space Tree
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Generated directly from the backend recursive execution ({result.tree.nodes.length} nodes). Drag or scroll inside the canvas to inspect.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTreePreview((v) => !v)}
              className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] underline underline-offset-4"
            >
              {showTreePreview ? 'Hide tree' : 'Show tree'}
            </button>
          </div>
          {showTreePreview && (
            <StateTreeView
              mode="backtracking"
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

      {/* Collapsible Algorithm Pseudocode & Complexity Analysis */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden">
        <button
          type="button"
          aria-expanded={showAnalysis}
          onClick={() => setShowAnalysis((v) => !v)}
          className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F8FAFC] transition-colors"
        >
          <div className="flex items-center gap-3">
            <Code2 className="w-5 h-5 text-[#2563EB] shrink-0" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#172033]">
                Algorithm Pseudocode &amp; Complexity Analysis
              </h2>
              <p className="text-xs text-[#64748B]">
                Matches the live Backtracking implementation in server/backtracking.ts (with failedStates memoization).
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
              <pre className="p-4 text-xs font-mono leading-relaxed text-[#172033] min-w-[600px]">
                {BT_PSEUDOCODE_LINES.map((line, i) => {
                  const rowCls =
                    line.tone === 'goal'
                      ? 'bg-[#DCFCE7]/70 text-[#14532D]'
                      : line.tone === 'memo'
                        ? 'bg-[#EFF6FF] text-[#1E3A8A]'
                        : line.tone === 'backtrack'
                          ? 'bg-[#FFFBEB] text-[#78350F]'
                          : line.tone === 'key'
                            ? 'bg-[#F1F5F9] text-[#0F172A]'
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
              <div className="p-3.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] space-y-1">
                <div className="font-semibold text-[#166534]">Base Case &amp; Early Return</div>
                <p className="text-[#14532D] leading-relaxed">
                  Stops immediately on the first empty board and returns <code>true</code> up the call stack without searching for higher scores.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] space-y-1">
                <div className="font-semibold text-[#1D4ED8]">failedStates Memoization</div>
                <p className="text-[#1E3A8A] leading-relaxed">
                  A board is added to <code>failedStates</code> only after all its branches finish unsuccessfully (and <code>limitReached</code> is false).
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-semibold text-[#172033]">Move Generation</div>
                <p className="text-[#475569] leading-relaxed">
                  4-directional BFS identifies connected groups of size ≥ 2, then sorts them by row-major order or largest group first.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] space-y-1">
                <div className="font-semibold text-[#92400E]">Backtracking Step</div>
                <p className="text-[#78350F] leading-relaxed">
                  If a recursive call fails, the move is popped from <code>moveStack</code>, the parent board is restored, and the next group is tried.
                </p>
              </div>
            </div>

            {/* Symbols & Complexity */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                <h3 className="font-semibold text-[#172033]">Symbol Definitions</h3>
                <ul className="space-y-1 text-[#475569] font-mono">
                  <li><strong className="text-[#172033]">N = R · C</strong> — total cells on the board (rows × columns)</li>
                  <li><strong className="text-[#172033]">G</strong> — max valid connected groups at a single state (≤ N / 2)</li>
                  <li><strong className="text-[#172033]">D</strong> — maximum recursion depth (≤ N / 2)</li>
                  <li><strong className="text-[#172033]">|failedStates|</strong> — distinct boards proven unsolvable</li>
                </ul>
              </div>

              <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                <h3 className="font-semibold text-[#172033]">Time &amp; Space Complexity</h3>
                <p className="text-[#475569] leading-relaxed">
                  <strong className="text-[#172033]">Per-state work:</strong>{' '}
                  <code className="font-mono text-[#1D4ED8]">O(R·C)</code> for emptiness check, <code>boardKey</code>, BFS group detection, and <code>applyMove</code> (plus{' '}
                  <code className="font-mono text-[#1D4ED8]">O(G log G)</code> for sorting groups).
                </p>
                <p className="text-[#475569] leading-relaxed">
                  <strong className="text-[#172033]">Worst-case time:</strong>{' '}
                  <code className="font-mono text-[#1D4ED8]">O(G^D · (R·C + G log G))</code> — exponential in the worst case, practically bounded by <code>failedStates</code> and <code>nodeLimit</code>.
                </p>
                <p className="text-[#475569] leading-relaxed">
                  <strong className="text-[#172033]">Space:</strong>{' '}
                  <code className="font-mono text-[#1D4ED8]">O(D·R·C + |failedStates|·R·C + events + treeNodes)</code> for recursion frames, memoized keys, and capped visualization buffers.
                </p>
              </div>
            </div>

            {/* Theoretical Justification & References */}
            <div className="p-4 rounded-lg bg-[#EFF6FF]/60 border border-[#BFDBFE] text-xs space-y-1.5 text-[#1E3A8A]">
              <div className="font-semibold text-[#1D4ED8]">Why Failed-State Memoization Is Safe &amp; Textbook References</div>
              <p className="leading-relaxed">
                For board-clearing feasibility, whether a board state can reach the all-zero matrix depends solely on its current tile layout — not on the path or score accumulated to reach it. A board is added to <code>failedStates</code> only after every legal branch from it finishes unsuccessfully with <code>limitReached == false</code>, so skipping it on later revisits preserves completeness.
              </p>
              <p className="text-[11px] text-[#1E40AF]">
                References: E. Horowitz, S. Sahni &amp; S. Rajasekaran, <em>Fundamentals of Computer Algorithms</em> (2nd ed., 2008), Ch. 7 (Backtracking); A. Levitin, <em>Introduction to the Design and Analysis of Algorithms</em> (3rd ed., 2012), Ch. 12 §12.1; T. H. Cormen et al., <em>Introduction to Algorithms</em> (4th ed., MIT Press, 2022), Ch. 20 (BFS/DFS).
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
