import {
  BacktrackingOptimalResult,
  BacktrackingResult,
  Board,
  MoveRecord,
  ScoringConfig,
  StateTreeNode,
  TraceEvent,
} from '../shared/types.ts';
import { boardKey, cloneBoard, countRemainingTiles, isBoardEmpty } from './board.ts';
import { findValidGroups } from './groupDetection.ts';
import { applyMove, calculateGroupScore, removeCellsOnly } from './moveOperations.ts';

export interface BacktrackingOptions {
  nodeLimit?: number;
  maxEvents?: number;
  maxTreeNodes?: number;
  groupOrder?: 'row-major' | 'largest-first';
}

const DEFAULT_NODE_LIMIT = 2500;
const DEFAULT_MAX_EVENTS = 1600;
const DEFAULT_MAX_TREE_NODES = 400;

/**
 * Pure recursive Backtracking solver for Same Game.
 * Objective: Find ONE valid sequence of moves that completely clears the board.
 * Stops immediately once the first empty-board solution is discovered.
 */
export function solveBacktracking(
  puzzleId: string,
  puzzleName: string,
  initialBoard: Board,
  scoring: ScoringConfig,
  options: BacktrackingOptions = {}
): BacktrackingResult {
  const startTime = performance.now();
  const nodeLimit = Math.max(50, Math.min(20000, options.nodeLimit ?? DEFAULT_NODE_LIMIT));
  const maxEvents = Math.max(100, Math.min(5000, options.maxEvents ?? DEFAULT_MAX_EVENTS));
  const maxTreeNodes = Math.max(50, Math.min(1200, options.maxTreeNodes ?? DEFAULT_MAX_TREE_NODES));
  const groupOrder = options.groupOrder ?? 'row-major';

  const events: TraceEvent[] = [];
  let eventsTruncated = false;

  const treeNodes: StateTreeNode[] = [];
  const treeNodeMap = new Map<number, StateTreeNode>();
  let treeTruncated = false;
  let nextNodeId = 0;

  let nodesExplored = 0;
  let maxDepth = 0;
  let validGroupsIdentified = 0;
  let deadEnds = 0;
  let backtracks = 0;
  let duplicateStatesSkipped = 0;
  let limitReached = false;
  const failedStates = new Set<string>();

  let solutionFound = false;
  let winningMoves: MoveRecord[] = [];
  let winningScore = 0;
  let winningBoard: Board = cloneBoard(initialBoard);
  let winningLeafId = -1;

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
    status: StateTreeNode['status'];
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
        upperBound: null,
        estimatedTotal: null,
        bestScoreAtVisit: null,
        status: params.status,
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

  const updateNodeStatus = (id: number, status: StateTreeNode['status']) => {
    const node = treeNodeMap.get(id);
    if (node && node.status !== 'solution') {
      node.status = status;
    }
  };

  const rootId = createTreeNode({
    parentId: null,
    depth: 0,
    board: initialBoard,
    selectedColour: null,
    selectedCells: [],
    groupSize: 0,
    moveScore: 0,
    currentScore: 0,
    status: 'exploring',
  });

  pushEvent({
    type: 'start',
    nodeId: rootId,
    parentId: null,
    depth: 0,
    message: 'Started Backtracking search to find one valid board-clearing sequence.',
    board: cloneBoard(initialBoard),
    highlightCells: [],
    highlightColour: null,
    removedCount: 0,
    moveScore: 0,
    currentScore: 0,
    upperBound: null,
    estimatedTotal: null,
    bestScore: 0,
    nodesExplored: 0,
    nodesPruned: 0,
    validGroupsCount: 0,
    deadEnds: 0,
    backtracks: 0,
  });

  const moveStack: MoveRecord[] = [];

  const dfs = (board: Board, depth: number, currentScore: number, nodeId: number): boolean => {
    if (nodesExplored >= nodeLimit) {
      limitReached = true;
      pushEvent(
        {
          type: 'limit_reached',
          nodeId,
          parentId: treeNodeMap.get(nodeId)?.parentId ?? null,
          depth,
          message: `Search interrupted at node limit (${nodeLimit}). Solvability is unproven — this board may still be clearable.`,
          board: cloneBoard(board),
          highlightCells: [],
          highlightColour: null,
          removedCount: 0,
          moveScore: 0,
          currentScore,
          upperBound: null,
          estimatedTotal: null,
          bestScore: winningScore,
          nodesExplored,
          nodesPruned: 0,
          duplicateStatesSkipped,
          validGroupsCount: validGroupsIdentified,
          deadEnds,
          backtracks,
        },
        true
      );
      return false;
    }

    nodesExplored++;
    if (depth > maxDepth) maxDepth = depth;

    // Goal check: Empty board!
    if (isBoardEmpty(board)) {
      const finalTotal =
        currentScore + (scoring.completionBonus > 0 ? scoring.completionBonus : 0);
      solutionFound = true;
      winningMoves = moveStack.map((m) => ({
        ...m,
        cells: m.cells.map(([r, c]) => [r, c]),
        boardAfter: cloneBoard(m.boardAfter),
      }));
      winningScore = finalTotal;
      winningBoard = cloneBoard(board);
      winningLeafId = nodeId;
      const leaf = treeNodeMap.get(nodeId);
      if (leaf) {
        leaf.isTerminal = true;
        leaf.isCleared = true;
        leaf.currentScore = finalTotal;
        leaf.status = 'solution';
      }

      pushEvent(
        {
          type: 'solution_found',
          nodeId,
          parentId: leaf?.parentId ?? null,
          depth,
          message: `Board cleared in ${depth} move${depth === 1 ? '' : 's'}! Total score: ${finalTotal}${
            scoring.completionBonus > 0 ? ` (includes +${scoring.completionBonus} completion bonus)` : ''
          }.`,
          board: cloneBoard(board),
          highlightCells: [],
          highlightColour: null,
          removedCount: 0,
          moveScore: 0,
          currentScore: finalTotal,
          upperBound: null,
          estimatedTotal: null,
          bestScore: finalTotal,
          nodesExplored,
          nodesPruned: 0,
          duplicateStatesSkipped,
          validGroupsCount: validGroupsIdentified,
          deadEnds,
          backtracks,
          nodeStatusUpdate: [{ nodeId, status: 'solution' }],
        },
        true
      );
      return true;
    }

    // Duplicate-state check: skip boards already proven unsolvable via backtracking
    const stateKey = boardKey(board);
    if (failedStates.has(stateKey)) {
      duplicateStatesSkipped++;
      const dupNode = treeNodeMap.get(nodeId);
      if (dupNode) {
        dupNode.isTerminal = true;
        dupNode.isCleared = false;
        dupNode.status = 'backtracked';
      }
      pushEvent({
        type: 'duplicate_skipped',
        nodeId,
        parentId: dupNode?.parentId ?? null,
        depth,
        message: `Skipped duplicate board state at depth ${depth} (already proven unsolvable earlier).`,
        board: cloneBoard(board),
        highlightCells: [],
        highlightColour: null,
        removedCount: 0,
        moveScore: 0,
        currentScore,
        upperBound: null,
        estimatedTotal: null,
        bestScore: winningScore,
        nodesExplored,
        nodesPruned: 0,
        duplicateStatesSkipped,
        validGroupsCount: validGroupsIdentified,
        deadEnds,
        backtracks,
        nodeStatusUpdate: [{ nodeId, status: 'backtracked' }],
      });
      return false;
    }

    // Identify valid connected groups (size >= 2)
    const groups = findValidGroups(board);
    if (groupOrder === 'largest-first') {
      groups.sort((a, b) => b.size - a.size || a.cells[0][0] - b.cells[0][0] || a.cells[0][1] - b.cells[0][1]);
    } else {
      groups.sort((a, b) => a.cells[0][0] - b.cells[0][0] || a.cells[0][1] - b.cells[0][1]);
    }
    validGroupsIdentified += groups.length;

    pushEvent({
      type: 'search_groups',
      nodeId,
      parentId: treeNodeMap.get(nodeId)?.parentId ?? null,
      depth,
      message:
        groups.length > 0
          ? `Found ${groups.length} valid group${groups.length === 1 ? '' : 's'} at depth ${depth}.`
          : `No valid connected groups remain (${countRemainingTiles(board)} tile${
              countRemainingTiles(board) === 1 ? '' : 's'
            } stranded).`,
      board: cloneBoard(board),
      highlightCells: [],
      highlightColour: null,
      removedCount: 0,
      moveScore: 0,
      currentScore,
      upperBound: null,
      estimatedTotal: null,
      bestScore: winningScore,
      nodesExplored,
      nodesPruned: 0,
      validGroupsCount: validGroupsIdentified,
      deadEnds,
      backtracks,
    });

    // Dead end: board is non-empty, yet zero valid moves remain
    if (groups.length === 0) {
      deadEnds++;
      const node = treeNodeMap.get(nodeId);
      if (node) {
        node.isTerminal = true;
        node.isCleared = false;
        node.status = 'dead_end';
      }
      pushEvent({
        type: 'dead_end',
        nodeId,
        parentId: node?.parentId ?? null,
        depth,
        message: `Dead end at depth ${depth}: ${countRemainingTiles(board)} unremovable tile${
          countRemainingTiles(board) === 1 ? '' : 's'
        } remaining.`,
        board: cloneBoard(board),
        highlightCells: [],
        highlightColour: null,
        removedCount: 0,
        moveScore: 0,
        currentScore,
        upperBound: null,
        estimatedTotal: null,
        bestScore: winningScore,
        nodesExplored,
        nodesPruned: 0,
        validGroupsCount: validGroupsIdentified,
        deadEnds,
        backtracks,
        nodeStatusUpdate: [{ nodeId, status: 'dead_end' }],
      });
      return false;
    }

    for (let i = 0; i < groups.length; i++) {
      if (limitReached) return false;
      const g = groups[i];
      const anchor = g.cells[0];

      pushEvent({
        type: i === 0 ? 'select_move' : 'try_alternative',
        nodeId,
        parentId: treeNodeMap.get(nodeId)?.parentId ?? null,
        depth,
        message: `${
          i === 0 ? 'Selected' : `Trying alternative (${i + 1}/${groups.length}):`
        } colour ${g.colour} group at (${anchor[0]}, ${anchor[1]}) — size ${g.size}, +${g.score} pts.`,
        board: cloneBoard(board),
        highlightCells: g.cells.map(([r, c]) => [r, c]),
        highlightColour: g.colour,
        removedCount: g.size,
        moveScore: g.score,
        currentScore,
        upperBound: null,
        estimatedTotal: null,
        bestScore: winningScore,
        nodesExplored,
        nodesPruned: 0,
        validGroupsCount: validGroupsIdentified,
        deadEnds,
        backtracks,
      });

      const boardWithoutGroup = removeCellsOnly(board, g.cells);
      const nextBoard = applyMove(board, g.cells);
      const nextScore = currentScore + g.score;

      pushEvent({
        type: 'remove_group',
        nodeId,
        parentId: treeNodeMap.get(nodeId)?.parentId ?? null,
        depth,
        message: `Removing ${g.size} connected colour ${g.colour} tile${g.size === 1 ? '' : 's'} (+${g.score} pts).`,
        board: boardWithoutGroup,
        highlightCells: g.cells.map(([r, c]) => [r, c]),
        highlightColour: g.colour,
        removedCount: g.size,
        moveScore: g.score,
        currentScore: nextScore,
        upperBound: null,
        estimatedTotal: null,
        bestScore: winningScore,
        nodesExplored,
        nodesPruned: 0,
        duplicateStatesSkipped,
        validGroupsCount: validGroupsIdentified,
        deadEnds,
        backtracks,
      });

      const childId = createTreeNode({
        parentId: nodeId,
        depth: depth + 1,
        board: nextBoard,
        selectedColour: g.colour,
        selectedCells: g.cells,
        groupSize: g.size,
        moveScore: g.score,
        currentScore: nextScore,
        status: 'exploring',
      });

      pushEvent({
        type: 'board_updated',
        nodeId: childId,
        parentId: nodeId,
        depth: depth + 1,
        message: `Gravity and column shift complete. Score: ${nextScore}. Recursing to depth ${
          depth + 1
        }.`,
        board: cloneBoard(nextBoard),
        highlightCells: [],
        highlightColour: null,
        removedCount: g.size,
        moveScore: g.score,
        currentScore: nextScore,
        upperBound: null,
        estimatedTotal: null,
        bestScore: winningScore,
        nodesExplored,
        nodesPruned: 0,
        duplicateStatesSkipped,
        validGroupsCount: validGroupsIdentified,
        deadEnds,
        backtracks,
        nodeStatusUpdate: [{ nodeId: childId, status: 'exploring' }],
      });

      moveStack.push({
        moveNumber: depth + 1,
        colour: g.colour,
        cells: g.cells.map(([r, c]) => [r, c]),
        size: g.size,
        moveScore: g.score,
        totalScoreAfter: nextScore,
        boardAfter: cloneBoard(nextBoard),
      });

      if (dfs(nextBoard, depth + 1, nextScore, childId)) {
        return true;
      }

      moveStack.pop();
      if (limitReached) {
        return false;
      }

      backtracks++;
      const childNode = treeNodeMap.get(childId);
      if (childNode && childNode.status !== 'dead_end') {
        updateNodeStatus(childId, 'backtracked');
      }

      pushEvent({
        type: 'backtrack',
        nodeId,
        parentId: treeNodeMap.get(nodeId)?.parentId ?? null,
        depth,
        message: `Backtracking from depth ${depth + 1} to depth ${depth}. Restored previous board state.`,
        board: cloneBoard(board),
        highlightCells: g.cells.map(([r, c]) => [r, c]),
        highlightColour: g.colour,
        removedCount: 0,
        moveScore: 0,
        currentScore,
        upperBound: null,
        estimatedTotal: null,
        bestScore: winningScore,
        nodesExplored,
        nodesPruned: 0,
        duplicateStatesSkipped,
        validGroupsCount: validGroupsIdentified,
        deadEnds,
        backtracks,
        nodeStatusUpdate:
          childNode && childNode.status !== 'dead_end'
            ? [{ nodeId: childId, status: 'backtracked' }]
            : undefined,
      });
    }

    if (!limitReached) {
      failedStates.add(stateKey);
    }
    return false;
  };

  dfs(cloneBoard(initialBoard), 0, 0, rootId);

  // Mark winning solution path on the tree
  const bestPathNodeIds: number[] = [];
  if (solutionFound && winningLeafId >= 0) {
    let cursor: number | null = winningLeafId;
    while (cursor !== null) {
      bestPathNodeIds.push(cursor);
      const node = treeNodeMap.get(cursor);
      if (!node) break;
      node.status = 'solution';
      node.isOnBestPath = true;
      cursor = node.parentId;
    }
    bestPathNodeIds.reverse();
  } else if (!limitReached) {
    const rootNode = treeNodeMap.get(rootId);
    if (rootNode && rootNode.status !== 'dead_end') {
      rootNode.status = 'backtracked';
    }
    pushEvent(
      {
        type: 'no_solution',
        nodeId: rootId,
        parentId: null,
        depth: 0,
        message: 'Search completed. No valid sequence can completely clear this board.',
        board: cloneBoard(initialBoard),
        highlightCells: [],
        highlightColour: null,
        removedCount: 0,
        moveScore: 0,
        currentScore: 0,
        upperBound: null,
        estimatedTotal: null,
        bestScore: 0,
        nodesExplored,
        nodesPruned: 0,
        duplicateStatesSkipped,
        validGroupsCount: validGroupsIdentified,
        deadEnds,
        backtracks,
      },
      true
    );
  }

  const executionTimeMs = Number((performance.now() - startTime).toFixed(3));

  return {
    algorithm: 'backtracking',
    puzzleId,
    puzzleName,
    initialBoard: cloneBoard(initialBoard),
    scoring: { ...scoring },
    solved: solutionFound,
    cleared: solutionFound,
    searchStatus: limitReached ? 'limit_reached' : 'completed',
    finalBoard: winningBoard,
    finalScore: winningScore,
    movesCount: winningMoves.length,
    moveSequence: winningMoves,
    stats: {
      nodesExplored,
      maxDepth,
      validGroupsIdentified,
      deadEnds,
      backtracks,
      duplicateStatesSkipped,
      executionTimeMs,
      treeNodeCount: treeNodes.length,
      limitReached,
      nodeLimit,
    },
    events,
    eventsTruncated,
    tree: {
      nodes: treeNodes,
      rootId,
      bestPathNodeIds,
      truncated: treeTruncated,
    },
    groupOrder,
  };
}

export interface BacktrackingOptimalOptions {
  nodeLimit?: number;
  groupOrder?: 'row-major' | 'largest-first';
}

const DEFAULT_OPT_NODE_LIMIT = 25000;

/**
 * Optimization Backtracking solver for Same Game.
 *
 * Objective: Maximize total terminal score (IDENTICAL objective to Branch & Bound).
 * - Uses the exact same (n - 2)^2 scoring formula and completionBonus rules.
 * - Uses the exact same valid-move generator (findValidGroups) and transition (applyMove).
 * - Uses the exact same terminal-state definition (empty board OR 0 valid moves left).
 * - Uses NO upper-bound pruning, NO dominance map, and NO failed-state memoization.
 *
 * Exists specifically to provide a mathematically fair Q13 comparison against
 * Branch & Bound on the exact same optimization problem.
 */
export function solveBacktrackingOptimal(
  puzzleId: string,
  puzzleName: string,
  initialBoard: Board,
  scoring: ScoringConfig,
  options: BacktrackingOptimalOptions = {}
): BacktrackingOptimalResult {
  const startTime = performance.now();
  const nodeLimit = Math.max(50, Math.min(200000, options.nodeLimit ?? DEFAULT_OPT_NODE_LIMIT));
  const groupOrder = options.groupOrder ?? 'row-major';

  let nodesExplored = 0;
  let deadEnds = 0;
  let terminalStatesEvaluated = 0;
  let bestUpdates = 0;
  let maxDepth = 0;
  let limitReached = false;

  let bestScore = -1; // -1 so terminal score 0 still becomes incumbent
  let bestCleared = false;
  let bestBoard: Board = cloneBoard(initialBoard);
  let bestMoves: MoveRecord[] = [];
  const moveStack: MoveRecord[] = [];

  const dfs = (board: Board, depth: number, currentScore: number): void => {
    if (limitReached) return;
    if (nodesExplored >= nodeLimit) {
      limitReached = true;
      return;
    }

    nodesExplored++;
    if (depth > maxDepth) maxDepth = depth;

    const cleared = isBoardEmpty(board);
    const groups = cleared ? [] : findValidGroups(board);

    // Identical terminal-state definition to Branch & Bound:
    // either the board is completely cleared, OR no valid moves remain.
    if (cleared || groups.length === 0) {
      terminalStatesEvaluated++;
      if (!cleared) deadEnds++;

      const terminalScore =
        currentScore + (cleared && scoring.completionBonus > 0 ? scoring.completionBonus : 0);

      if (terminalScore > bestScore) {
        bestScore = terminalScore;
        bestCleared = cleared;
        bestBoard = cloneBoard(board);
        bestMoves = moveStack.map((m) => ({
          ...m,
          cells: m.cells.map(([r, c]) => [r, c]),
          boardAfter: cloneBoard(m.boardAfter),
        }));
        bestUpdates++;
      }
      return;
    }

    if (groupOrder === 'largest-first') {
      groups.sort(
        (a, b) =>
          b.size - a.size || a.cells[0][0] - b.cells[0][0] || a.cells[0][1] - b.cells[0][1]
      );
    } else {
      groups.sort((a, b) => a.cells[0][0] - b.cells[0][0] || a.cells[0][1] - b.cells[0][1]);
    }

    for (let i = 0; i < groups.length; i++) {
      if (limitReached) return;
      const g = groups[i];
      const nextBoard = applyMove(board, g.cells);
      const moveScore = calculateGroupScore(g.size);
      const nextScore = currentScore + moveScore;

      moveStack.push({
        moveNumber: depth + 1,
        colour: g.colour,
        cells: g.cells.map(([r, c]) => [r, c]),
        size: g.size,
        moveScore,
        totalScoreAfter: nextScore,
        boardAfter: cloneBoard(nextBoard),
      });

      dfs(nextBoard, depth + 1, nextScore);
      moveStack.pop();
    }
  };

  dfs(cloneBoard(initialBoard), 0, 0);

  const executionTimeMs = Number((performance.now() - startTime).toFixed(3));
  const finalScore = Math.max(0, bestScore);

  return {
    algorithm: 'backtracking-optimal',
    puzzleId,
    puzzleName,
    initialBoard: cloneBoard(initialBoard),
    scoring: { ...scoring },
    solved: bestScore >= 0,
    cleared: bestCleared,
    optimalityGuaranteed: !limitReached,
    limitReached,
    searchStatus: limitReached ? 'limit_reached' : 'completed',
    finalBoard: bestBoard,
    finalScore,
    movesCount: bestMoves.length,
    moveSequence: bestMoves,
    stats: {
      nodesExplored,
      deadEnds,
      terminalStatesEvaluated,
      bestUpdates,
      maxDepth,
      executionTimeMs,
      nodeLimit,
      limitReached,
    },
    groupOrder,
  };
}

