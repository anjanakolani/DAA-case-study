import {
  Board,
  BranchBoundResult,
  MoveRecord,
  ScoringConfig,
  StateTreeNode,
  TraceEvent,
} from '../shared/types.ts';
import {
  boardKey,
  cloneBoard,
  countColours,
  countRemainingTiles,
  isBoardEmpty,
} from './board.ts';
import { findValidGroups } from './groupDetection.ts';
import { applyMove, calculateGroupScore } from './moveOperations.ts';

export interface BranchBoundOptions {
  nodeLimit?: number;
  maxEvents?: number;
  maxTreeNodes?: number;
  strategy?: 'best-first' | 'dfs-ordered';
}

const DEFAULT_NODE_LIMIT = 4000;
const DEFAULT_MAX_EVENTS = 1400;
const DEFAULT_MAX_TREE_NODES = 420;

/**
 * Admissible upper bound for the remaining Same Game board.
 *
 * Proof of admissibility:
 * The group scoring function f(n) = (n - 2)^2 is strictly superadditive for n >= 2.
 * For any two integers a >= 2 and b >= 2:
 *   f(a + b) = (a + b - 2)^2 = (a-2)^2 + (b-2)^2 + 2(a-2)(b-2) + 4(a-2) + 4(b-2) + 4 > f(a) + f(b).
 * Therefore, if colour c has k remaining tiles, ANY sequence of valid removals of colour c
 * (even if tiles magically merged into one single connected group) yields AT MOST (k - 2)^2.
 *
 * If a completion bonus B > 0 is configured, it can only be earned if the board is non-empty
 * and NO colour has exactly 1 remaining tile (an isolated tile can never be removed).
 */
export function computeUpperBound(
  board: Board,
  scoring: ScoringConfig
): {
  totalUpperBound: number;
  bonusUpperBound: number;
  breakdown: Record<number, { count: number; maxGroupScore: number }>;
} {
  const counts = countColours(board);
  const breakdown: Record<number, { count: number; maxGroupScore: number }> = {};
  let total = 0;
  let hasSingle = false;
  let hasAnyTile = false;

  for (const key of Object.keys(counts)) {
    const colour = Number(key);
    const count = counts[colour];
    hasAnyTile = true;
    if (count === 1) {
      hasSingle = true;
      breakdown[colour] = { count, maxGroupScore: 0 };
    } else {
      const maxGroupScore = calculateGroupScore(count);
      breakdown[colour] = { count, maxGroupScore };
      total += maxGroupScore;
    }
  }

  let bonusUpperBound = 0;
  if (!hasAnyTile && scoring.completionBonus > 0) {
    // Board is already completely cleared: the completion bonus is exact and guaranteed.
    bonusUpperBound = scoring.completionBonus;
    total += bonusUpperBound;
  } else if (hasAnyTile && !hasSingle && scoring.completionBonus > 0) {
    bonusUpperBound = scoring.completionBonus;
    total += bonusUpperBound;
  }

  return {
    totalUpperBound: total,
    bonusUpperBound,
    breakdown,
  };
}

interface SearchFrame {
  nodeId: number;
  parentId: number | null;
  depth: number;
  board: Board;
  currentScore: number;
  upperBound: number;
  estimatedTotal: number;
  moves: MoveRecord[];
}

/**
 * Binary max-heap ordered by:
 *   1. highest estimatedTotal (g + UB)
 *   2. highest currentScore (g)
 *   3. deepest depth
 *   4. lowest nodeId (deterministic tie-break)
 * Provides O(log |F|) push and pop for Best-First Branch & Bound.
 */
class BinaryMaxHeap<T> {
  private readonly items: T[] = [];
  constructor(private readonly compareHigherPriority: (a: T, b: T) => boolean) {}

  get size(): number {
    return this.items.length;
  }

  peek(): T | undefined {
    return this.items[0];
  }

  push(item: T): void {
    this.items.push(item);
    this.siftUp(this.items.length - 1);
  }

  pop(): T | undefined {
    const len = this.items.length;
    if (len === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (len > 1) {
      this.items[0] = last;
      this.siftDown(0);
    }
    return top;
  }

  private siftUp(index: number): void {
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.compareHigherPriority(this.items[i], this.items[parent])) break;
      const tmp = this.items[i];
      this.items[i] = this.items[parent];
      this.items[parent] = tmp;
      i = parent;
    }
  }

  private siftDown(index: number): void {
    let i = index;
    const len = this.items.length;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let best = i;
      if (left < len && this.compareHigherPriority(this.items[left], this.items[best])) {
        best = left;
      }
      if (right < len && this.compareHigherPriority(this.items[right], this.items[best])) {
        best = right;
      }
      if (best === i) break;
      const tmp = this.items[i];
      this.items[i] = this.items[best];
      this.items[best] = tmp;
      i = best;
    }
  }
}

function isHigherPriorityFrame(a: SearchFrame, b: SearchFrame): boolean {
  if (a.estimatedTotal !== b.estimatedTotal) return a.estimatedTotal > b.estimatedTotal;
  if (a.currentScore !== b.currentScore) return a.currentScore > b.currentScore;
  if (a.depth !== b.depth) return a.depth > b.depth;
  return a.nodeId < b.nodeId;
}

/**
 * Branch and Bound solver maximizing total configured Same Game score.
 * Uses the proven admissible upper bound above.
 * Prunes any node where: currentScore + upperBound <= bestTerminalScore.
 * Guarantees optimality whenever limitReached is false.
 *
 * Complexity:
 * - Best-First (BinaryMaxHeap): Time O(G^D * (N + log |F|)) worst-case;
 *   Frontier memory O(|F| * N), state map O(|S| * N),
 *   trace buffer O(min(events, maxEvents) * N), tree buffer O(min(nodes, maxTreeNodes) * N).
 * - DFS-ordered (LIFO stack): Time O(G^D * N) worst-case;
 *   Frontier memory O(G * D * N), plus state map / bounded trace / bounded tree.
 */
export function solveBranchAndBound(
  puzzleId: string,
  puzzleName: string,
  initialBoard: Board,
  scoring: ScoringConfig,
  options: BranchBoundOptions = {}
): BranchBoundResult {
  const startTime = performance.now();
  const nodeLimit = Math.max(50, Math.min(25000, options.nodeLimit ?? DEFAULT_NODE_LIMIT));
  const maxEvents = Math.max(100, Math.min(5000, options.maxEvents ?? DEFAULT_MAX_EVENTS));
  const maxTreeNodes = Math.max(50, Math.min(1200, options.maxTreeNodes ?? DEFAULT_MAX_TREE_NODES));
  const strategy = options.strategy ?? 'best-first';

  const events: TraceEvent[] = [];
  let eventsTruncated = false;

  const treeNodes: StateTreeNode[] = [];
  const treeNodeMap = new Map<number, StateTreeNode>();
  let treeTruncated = false;
  let nextNodeId = 0;

  let nodesExplored = 0;
  let nodesExpanded = 0;
  let nodesPruned = 0;
  let duplicateStatesSkipped = 0;
  let maxDepth = 0;
  let terminalStatesEvaluated = 0;
  let bestUpdates = 0;
  let limitReached = false;

  // Tracks the highest accumulated score for which each board state has ALREADY been expanded.
  // Pruning any future arrival at the same board with score <= expandedBest preserves optimality.
  const expandedBest = new Map<string, number>();

  let bestScore = -1; // -1 so the first terminal state (even score 0) sets the incumbent
  let bestCleared = false;
  let bestBoard: Board = cloneBoard(initialBoard);
  let bestMoves: MoveRecord[] = [];
  let bestLeafId = -1;

  const pushEvent = (evt: Omit<TraceEvent, 'stepIndex'>, critical = false) => {
    if (events.length < maxEvents) {
      events.push({ ...evt, stepIndex: events.length });
    } else {
      eventsTruncated = true;
      if (critical && events.length > 0) {
        events[events.length - 1] = { ...evt, stepIndex: events.length - 1 };
      }
    }
  };

  const createTreeNode = (params: {
    parentId: number | null;
    depth: number;
    board: Board;
    selectedColour: number | null;
    selectedCells: [number, number][];
    groupSize: number;
    moveScore: number;
    currentScore: number;
    upperBound: number;
    breakdown: Record<number, { count: number; maxGroupScore: number }>;
    bonusUpperBound: number;
    estimatedTotal: number;
    bestScoreAtVisit: number;
    status: StateTreeNode['status'];
    prunedReason?: string;
    isTerminal?: boolean;
    isCleared?: boolean;
  }): number => {
    const id = nextNodeId++;
    if (treeNodes.length < maxTreeNodes) {
      const node: StateTreeNode = {
        id,
        parentId: params.parentId,
        childrenIds: [],
        depth: params.depth,
        moveNumber: params.depth,
        board: cloneBoard(params.board),
        remainingTiles: countRemainingTiles(params.board),
        selectedColour: params.selectedColour,
        selectedCells: params.selectedCells.map(([r, c]) => [r, c]),
        groupSize: params.groupSize,
        moveScore: params.moveScore,
        currentScore: params.currentScore,
        upperBound: params.upperBound,
        upperBoundBreakdown: params.breakdown,
        bonusUpperBound: params.bonusUpperBound,
        estimatedTotal: params.estimatedTotal,
        bestScoreAtVisit: params.bestScoreAtVisit >= 0 ? params.bestScoreAtVisit : null,
        status: params.status,
        prunedReason: params.prunedReason,
        isOnBestPath: false,
        isTerminal: Boolean(params.isTerminal),
        isCleared: Boolean(params.isCleared),
      };
      treeNodes.push(node);
      treeNodeMap.set(id, node);
      if (params.parentId !== null) {
        const parent = treeNodeMap.get(params.parentId);
        if (parent) parent.childrenIds.push(id);
      }
    } else {
      treeTruncated = true;
    }
    return id;
  };

  const rootUB = computeUpperBound(initialBoard, scoring);
  const rootEstimated = rootUB.totalUpperBound;

  const rootId = createTreeNode({
    parentId: null,
    depth: 0,
    board: initialBoard,
    selectedColour: null,
    selectedCells: [],
    groupSize: 0,
    moveScore: 0,
    currentScore: 0,
    upperBound: rootUB.totalUpperBound,
    breakdown: rootUB.breakdown,
    bonusUpperBound: rootUB.bonusUpperBound,
    estimatedTotal: rootEstimated,
    bestScoreAtVisit: -1,
    status: 'exploring',
  });

  pushEvent({
    type: 'start',
    nodeId: rootId,
    parentId: null,
    depth: 0,
    message: `Started Branch & Bound (${strategy}) maximizing score. Initial admissible upper bound: ${rootUB.totalUpperBound}.`,
    board: cloneBoard(initialBoard),
    highlightCells: [],
    highlightColour: null,
    removedCount: 0,
    moveScore: 0,
    currentScore: 0,
    upperBound: rootUB.totalUpperBound,
    upperBoundBreakdown: rootUB.breakdown,
    bonusUpperBound: rootUB.bonusUpperBound,
    estimatedTotal: rootEstimated,
    bestScore: 0,
    hasIncumbent: false,
    frontierSize: 1,
    nodesExplored: 0,
    nodesExpanded: 0,
    nodesPruned: 0,
    duplicateStatesSkipped: 0,
    validGroupsCount: 0,
    deadEnds: 0,
    backtracks: 0,
  });

  const rootFrame: SearchFrame = {
    nodeId: rootId,
    parentId: null,
    depth: 0,
    board: cloneBoard(initialBoard),
    currentScore: 0,
    upperBound: rootUB.totalUpperBound,
    estimatedTotal: rootEstimated,
    moves: [],
  };

  const bestFirstHeap = new BinaryMaxHeap<SearchFrame>(isHigherPriorityFrame);
  const dfsStack: SearchFrame[] = [];
  let frontierPeakSize = 1;

  const pushFrontier = (frame: SearchFrame) => {
    if (strategy === 'dfs-ordered') {
      dfsStack.push(frame);
      if (dfsStack.length > frontierPeakSize) frontierPeakSize = dfsStack.length;
    } else {
      bestFirstHeap.push(frame);
      if (bestFirstHeap.size > frontierPeakSize) frontierPeakSize = bestFirstHeap.size;
    }
  };

  const frontierSize = (): number =>
    strategy === 'dfs-ordered' ? dfsStack.length : bestFirstHeap.size;

  const peekFrontier = (): SearchFrame | undefined =>
    strategy === 'dfs-ordered' ? dfsStack[dfsStack.length - 1] : bestFirstHeap.peek();

  const popFrontier = (): SearchFrame | undefined =>
    strategy === 'dfs-ordered' ? dfsStack.pop() : bestFirstHeap.pop();

  pushFrontier(rootFrame);

  while (frontierSize() > 0) {
    if (nodesExplored >= nodeLimit) {
      limitReached = true;
      const head = peekFrontier()!;
      pushEvent(
        {
          type: 'limit_reached',
          nodeId: head.nodeId,
          parentId: head.parentId,
          depth: head.depth,
          message: `Search interrupted at node limit (${nodeLimit}). Optimality is NOT guaranteed for the best terminal score found so far (${Math.max(
            0,
            bestScore
          )}).`,
          board: cloneBoard(bestBoard),
          highlightCells: [],
          highlightColour: null,
          removedCount: 0,
          moveScore: 0,
          currentScore: Math.max(0, bestScore),
          upperBound: head.upperBound,
          estimatedTotal: head.estimatedTotal,
          bestScore: Math.max(0, bestScore),
          hasIncumbent: bestScore >= 0,
          frontierSize: frontierSize(),
          nodesExplored,
          nodesExpanded,
          nodesPruned,
          duplicateStatesSkipped,
          validGroupsCount: 0,
          deadEnds: 0,
          backtracks: 0,
        },
        true
      );
      break;
    }

    const frame = popFrontier()!;

    // Deferred pruning check against updated incumbent best terminal score
    if (bestScore >= 0 && frame.estimatedTotal <= bestScore) {
      nodesPruned++;
      const node = treeNodeMap.get(frame.nodeId);
      const reason = `UB Total (${frame.currentScore} + ${frame.upperBound} = ${frame.estimatedTotal}) <= Best terminal score (${bestScore}). Branch cannot strictly beat the incumbent.`;
      if (node) {
        node.status = 'pruned';
        node.bestScoreAtVisit = bestScore;
        node.prunedReason = reason;
      }
      pushEvent({
        type: 'prune',
        nodeId: frame.nodeId,
        parentId: frame.parentId,
        depth: frame.depth,
        message: `Pruned node #${frame.nodeId}: ${reason}`,
        board: cloneBoard(frame.board),
        highlightCells: [],
        highlightColour: null,
        removedCount: 0,
        moveScore: 0,
        currentScore: frame.currentScore,
        upperBound: frame.upperBound,
        upperBoundBreakdown: node?.upperBoundBreakdown,
        bonusUpperBound: node?.bonusUpperBound,
        estimatedTotal: frame.estimatedTotal,
        bestScore,
        hasIncumbent: true,
        frontierSize: frontierSize(),
        nodesExplored,
        nodesExpanded,
        nodesPruned,
        duplicateStatesSkipped,
        validGroupsCount: 0,
        deadEnds: 0,
        backtracks: 0,
        prunedReason: reason,
        nodeStatusUpdate: [{ nodeId: frame.nodeId, status: 'pruned' }],
      });
      continue;
    }

    // Sound duplicate-state dominance check: skip if identical board was already expanded with >= score
    const frameKey = boardKey(frame.board);
    const prevExpandedScore = expandedBest.get(frameKey);
    if (prevExpandedScore !== undefined && prevExpandedScore >= frame.currentScore) {
      nodesPruned++;
      duplicateStatesSkipped++;
      const node = treeNodeMap.get(frame.nodeId);
      const reason = `Dominated duplicate state: this exact board was already expanded with score ${prevExpandedScore} >= ${frame.currentScore}.`;
      if (node) {
        node.status = 'pruned';
        node.bestScoreAtVisit = bestScore >= 0 ? bestScore : null;
        node.prunedReason = reason;
      }
      pushEvent({
        type: 'prune',
        nodeId: frame.nodeId,
        parentId: frame.parentId,
        depth: frame.depth,
        message: `Pruned duplicate node #${frame.nodeId}: ${reason}`,
        board: cloneBoard(frame.board),
        highlightCells: [],
        highlightColour: null,
        removedCount: 0,
        moveScore: 0,
        currentScore: frame.currentScore,
        upperBound: frame.upperBound,
        upperBoundBreakdown: node?.upperBoundBreakdown,
        bonusUpperBound: node?.bonusUpperBound,
        estimatedTotal: frame.estimatedTotal,
        bestScore: Math.max(0, bestScore),
        hasIncumbent: bestScore >= 0,
        frontierSize: frontierSize(),
        nodesExplored,
        nodesExpanded,
        nodesPruned,
        duplicateStatesSkipped,
        validGroupsCount: 0,
        deadEnds: 0,
        backtracks: 0,
        prunedReason: reason,
        nodeStatusUpdate: [{ nodeId: frame.nodeId, status: 'pruned' }],
      });
      continue;
    }

    expandedBest.set(frameKey, frame.currentScore);
    nodesExplored++;
    if (frame.depth > maxDepth) maxDepth = frame.depth;

    const currentNode = treeNodeMap.get(frame.nodeId);
    if (currentNode) {
      currentNode.status = 'exploring';
      currentNode.bestScoreAtVisit = bestScore >= 0 ? bestScore : null;
    }

    pushEvent({
      type: 'explore_node',
      nodeId: frame.nodeId,
      parentId: frame.parentId,
      depth: frame.depth,
      message: `Exploring node #${frame.nodeId} (depth ${frame.depth}): score ${frame.currentScore}, UB ${frame.upperBound}, est. max ${frame.estimatedTotal}.`,
      board: cloneBoard(frame.board),
      highlightCells: [],
      highlightColour: null,
      removedCount: 0,
      moveScore: 0,
      currentScore: frame.currentScore,
      upperBound: frame.upperBound,
      upperBoundBreakdown: currentNode?.upperBoundBreakdown,
      bonusUpperBound: currentNode?.bonusUpperBound,
      estimatedTotal: frame.estimatedTotal,
      bestScore: Math.max(0, bestScore),
      hasIncumbent: bestScore >= 0,
      frontierSize: frontierSize(),
      nodesExplored,
      nodesExpanded,
      nodesPruned,
      duplicateStatesSkipped,
      validGroupsCount: 0,
      deadEnds: 0,
      backtracks: 0,
      nodeStatusUpdate: [{ nodeId: frame.nodeId, status: 'exploring' }],
    });

    const cleared = isBoardEmpty(frame.board);
    const groups = cleared ? [] : findValidGroups(frame.board);

    // Terminal state: either board empty or no valid moves left
    if (cleared || groups.length === 0) {
      terminalStatesEvaluated++;
      const terminalScore =
        frame.currentScore + (cleared && scoring.completionBonus > 0 ? scoring.completionBonus : 0);
      if (currentNode) {
        currentNode.isTerminal = true;
        currentNode.isCleared = cleared;
        currentNode.status = 'terminal';
        currentNode.currentScore = terminalScore;
        currentNode.upperBound = 0;
        currentNode.estimatedTotal = terminalScore;
      }

      if (terminalScore > bestScore) {
        bestScore = terminalScore;
        bestCleared = cleared;
        bestBoard = cloneBoard(frame.board);
        bestMoves = frame.moves.map((m) => ({
          ...m,
          cells: m.cells.map(([r, c]) => [r, c]),
          boardAfter: cloneBoard(m.boardAfter),
        }));
        bestLeafId = frame.nodeId;
        bestUpdates++;

        pushEvent({
          type: 'new_best',
          nodeId: frame.nodeId,
          parentId: frame.parentId,
          depth: frame.depth,
          message: `New best terminal score: ${bestScore} (${
            cleared
              ? 'empty board (cleared)'
              : `non-empty terminal board, ${countRemainingTiles(frame.board)} tiles left`
          }) in ${frame.moves.length} move${frame.moves.length === 1 ? '' : 's'}.`,
          board: cloneBoard(frame.board),
          highlightCells: [],
          highlightColour: null,
          removedCount: 0,
          moveScore: 0,
          currentScore: terminalScore,
          upperBound: 0,
          estimatedTotal: terminalScore,
          bestScore,
          nodesExplored,
          nodesPruned,
          validGroupsCount: 0,
          deadEnds: 0,
          backtracks: 0,
          nodeStatusUpdate: [{ nodeId: frame.nodeId, status: 'terminal' }],
        });
      } else {
        pushEvent({
          type: 'terminal_node',
          nodeId: frame.nodeId,
          parentId: frame.parentId,
          depth: frame.depth,
          message: `Terminal state reached (${
            cleared ? 'empty board (cleared)' : 'non-empty terminal board, no legal moves left'
          }) with score ${terminalScore} (<= best terminal score ${bestScore}).`,
          board: cloneBoard(frame.board),
          highlightCells: [],
          highlightColour: null,
          removedCount: 0,
          moveScore: 0,
          currentScore: terminalScore,
          upperBound: 0,
          estimatedTotal: terminalScore,
          bestScore,
          nodesExplored,
          nodesPruned,
          validGroupsCount: 0,
          deadEnds: 0,
          backtracks: 0,
          nodeStatusUpdate: [{ nodeId: frame.nodeId, status: 'terminal' }],
        });
      }
      continue;
    }

    // Order children: larger moves first so high-value incumbents arrive early to tighten pruning
    nodesExpanded++;
    groups.sort(
      (a, b) =>
        b.score - a.score ||
        b.size - a.size ||
        a.cells[0][0] - b.cells[0][0] ||
        a.cells[0][1] - b.cells[0][1]
    );

    const childrenToPush: SearchFrame[] = [];

    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      const nextBoard = applyMove(frame.board, g.cells);
      const nextScore = frame.currentScore + g.score;
      const ub = computeUpperBound(nextBoard, scoring);
      const estimatedTotal = nextScore + ub.totalUpperBound;
      const childKey = boardKey(nextBoard);
      const prevChildExpanded = expandedBest.get(childKey);

      const isBoundPruned = bestScore >= 0 && estimatedTotal <= bestScore;
      const isDominatedDup =
        !isBoundPruned && prevChildExpanded !== undefined && prevChildExpanded >= nextScore;
      const shouldPrune = isBoundPruned || isDominatedDup;
      const childStatus: StateTreeNode['status'] = shouldPrune ? 'pruned' : 'promising';
      const prunedReason = isBoundPruned
        ? `UB Total (${nextScore} + ${ub.totalUpperBound} = ${estimatedTotal}) <= Best terminal score (${bestScore}). Cannot strictly improve incumbent.`
        : isDominatedDup
          ? `Dominated duplicate state: already expanded with score ${prevChildExpanded} >= ${nextScore}.`
          : undefined;

      const childId = createTreeNode({
        parentId: frame.nodeId,
        depth: frame.depth + 1,
        board: nextBoard,
        selectedColour: g.colour,
        selectedCells: g.cells,
        groupSize: g.size,
        moveScore: g.score,
        currentScore: nextScore,
        upperBound: ub.totalUpperBound,
        breakdown: ub.breakdown,
        bonusUpperBound: ub.bonusUpperBound,
        estimatedTotal,
        bestScoreAtVisit: bestScore,
        status: childStatus,
        prunedReason,
      });

      if (shouldPrune) {
        nodesPruned++;
        if (isDominatedDup) duplicateStatesSkipped++;
        pushEvent({
          type: 'prune',
          nodeId: childId,
          parentId: frame.nodeId,
          depth: frame.depth + 1,
          message: isBoundPruned
            ? `Pruned child #${childId} (colour ${g.colour}, size ${g.size}): ${nextScore} + ${ub.totalUpperBound} = ${estimatedTotal} <= best ${bestScore}.`
            : `Pruned duplicate child #${childId} (colour ${g.colour}, size ${g.size}): already expanded at score ${prevChildExpanded} >= ${nextScore}.`,
          board: cloneBoard(nextBoard),
          highlightCells: g.cells.map(([r, c]) => [r, c]),
          highlightColour: g.colour,
          removedCount: g.size,
          moveScore: g.score,
          currentScore: nextScore,
          upperBound: ub.totalUpperBound,
          upperBoundBreakdown: ub.breakdown,
          bonusUpperBound: ub.bonusUpperBound,
          estimatedTotal,
          bestScore: Math.max(0, bestScore),
          hasIncumbent: bestScore >= 0,
          frontierSize: frontierSize(),
          nodesExplored,
          nodesExpanded,
          nodesPruned,
          duplicateStatesSkipped,
          validGroupsCount: groups.length,
          deadEnds: 0,
          backtracks: 0,
          prunedReason,
          nodeStatusUpdate: [{ nodeId: childId, status: 'pruned' }],
        });
      } else {
        pushEvent({
          type: 'promising',
          nodeId: childId,
          parentId: frame.nodeId,
          depth: frame.depth + 1,
          message: `Promising child #${childId} (colour ${g.colour}, size ${g.size}, +${g.score} pts): UB ${ub.totalUpperBound}, est. max ${estimatedTotal}${
            bestScore >= 0 ? ` > best ${bestScore}` : ''
          }.`,
          board: cloneBoard(nextBoard),
          highlightCells: g.cells.map(([r, c]) => [r, c]),
          highlightColour: g.colour,
          removedCount: g.size,
          moveScore: g.score,
          currentScore: nextScore,
          upperBound: ub.totalUpperBound,
          upperBoundBreakdown: ub.breakdown,
          bonusUpperBound: ub.bonusUpperBound,
          estimatedTotal,
          bestScore: Math.max(0, bestScore),
          hasIncumbent: bestScore >= 0,
          frontierSize: frontierSize() + 1,
          nodesExplored,
          nodesExpanded,
          nodesPruned,
          duplicateStatesSkipped,
          validGroupsCount: groups.length,
          deadEnds: 0,
          backtracks: 0,
          nodeStatusUpdate: [{ nodeId: childId, status: 'promising' }],
        });

        const moveRecord: MoveRecord = {
          moveNumber: frame.depth + 1,
          colour: g.colour,
          cells: g.cells.map(([r, c]) => [r, c]),
          size: g.size,
          moveScore: g.score,
          totalScoreAfter: nextScore,
          boardAfter: cloneBoard(nextBoard),
        };

        childrenToPush.push({
          nodeId: childId,
          parentId: frame.nodeId,
          depth: frame.depth + 1,
          board: nextBoard,
          currentScore: nextScore,
          upperBound: ub.totalUpperBound,
          estimatedTotal,
          moves: [...frame.moves, moveRecord],
        });
      }
    }

    if (currentNode && currentNode.status === 'exploring') {
      currentNode.status = 'promising';
    }

    // For DFS-ordered stack, push in reverse so highest-value child is popped first
    if (strategy === 'dfs-ordered') {
      for (let i = childrenToPush.length - 1; i >= 0; i--) {
        pushFrontier(childrenToPush[i]);
      }
    } else {
      for (let i = 0; i < childrenToPush.length; i++) {
        pushFrontier(childrenToPush[i]);
      }
    }
  }

  // Highlight optimal path on the state space tree
  const bestPathNodeIds: number[] = [];
  if (bestLeafId >= 0) {
    let cursor: number | null = bestLeafId;
    while (cursor !== null) {
      bestPathNodeIds.push(cursor);
      const node = treeNodeMap.get(cursor);
      if (!node) break;
      node.status = 'optimal';
      node.isOnBestPath = true;
      cursor = node.parentId;
    }
    bestPathNodeIds.reverse();
  }

  const finalScore = Math.max(0, bestScore);
  const optimalityGuaranteed = !limitReached;

  if (optimalityGuaranteed) {
    pushEvent(
      {
        type: 'search_complete',
        nodeId: bestLeafId >= 0 ? bestLeafId : rootId,
        parentId: null,
        depth: bestMoves.length,
        message: `Search completed! Optimal best terminal score is ${finalScore} (${
          bestCleared
            ? 'empty board (cleared)'
            : `non-empty terminal board, ${countRemainingTiles(bestBoard)} tiles left`
        }). Explored ${nodesExplored} nodes, pruned ${nodesPruned}.`,
        board: cloneBoard(bestBoard),
        highlightCells: [],
        highlightColour: null,
        removedCount: 0,
        moveScore: 0,
        currentScore: finalScore,
        upperBound: 0,
        estimatedTotal: finalScore,
        bestScore: finalScore,
        hasIncumbent: bestScore >= 0,
        frontierSize: frontierSize(),
        nodesExplored,
        nodesExpanded,
        nodesPruned,
        duplicateStatesSkipped,
        validGroupsCount: 0,
        deadEnds: 0,
        backtracks: 0,
      },
      true
    );
  }

  const executionTimeMs = Number((performance.now() - startTime).toFixed(3));
  const totalGenerated = nodesExplored + nodesPruned;
  const pruningRatePct =
    totalGenerated > 0 ? Number(((nodesPruned / totalGenerated) * 100).toFixed(1)) : 0;

  return {
    algorithm: 'branch-bound',
    puzzleId,
    puzzleName,
    initialBoard: cloneBoard(initialBoard),
    scoring: { ...scoring },
    solved: bestScore >= 0,
    cleared: bestCleared,
    optimalityGuaranteed,
    limitReached,
    searchStatus: limitReached ? 'limit_reached' : 'completed',
    finalBoard: bestBoard,
    finalScore,
    movesCount: bestMoves.length,
    moveSequence: bestMoves,
    stats: {
      nodesExplored,
      nodesExpanded,
      nodesPruned,
      duplicateStatesSkipped,
      frontierPeakSize,
      statesCached: expandedBest.size,
      maxDepth,
      terminalStatesEvaluated,
      bestUpdates,
      executionTimeMs,
      treeNodeCount: treeNodes.length,
      nodeLimit,
      initialUpperBound: rootUB.totalUpperBound,
      pruningRatePct,
    },
    events,
    eventsTruncated,
    tree: {
      nodes: treeNodes,
      rootId,
      bestPathNodeIds,
      truncated: treeTruncated,
    },
    strategy,
  };
}
