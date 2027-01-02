import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Maximize2,
  Minimize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { BBNodeStatus, BTNodeStatus, StateTreeNode } from '../../shared/types.ts';
import { getNodeStatusMeta, getTileStyle } from '../lib/colours.ts';
import { BoardGrid } from './BoardGrid.tsx';

interface StateTreeViewProps {
  mode: 'backtracking' | 'branch-bound';
  nodes: StateTreeNode[];
  rootId: number;
  bestPathNodeIds: number[];
  truncated?: boolean;
  /** Optional overrides during live step-by-step playback */
  liveStatuses?: Record<number, BTNodeStatus | BBNodeStatus>;
  activeNodeId?: number | null;
  visibleNodeIds?: Set<number> | null;
  heightClass?: string;
}

interface PositionedNode {
  node: StateTreeNode;
  x: number;
  y: number;
  effectiveStatus: BTNodeStatus | BBNodeStatus;
}

const NODE_W = 148;
const NODE_H = 74;
const H_GAP = 32;
const V_GAP = 86;

export function StateTreeView({
  mode,
  nodes,
  rootId,
  bestPathNodeIds,
  truncated = false,
  liveStatuses,
  activeNodeId = null,
  visibleNodeIds = null,
  heightClass = 'h-[620px]',
}: StateTreeViewProps) {
  const [selectedId, setSelectedId] = useState<number>(rootId);
  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(new Set());
  const [focusBestOnly, setFocusBestOnly] = useState(false);
  const [zoom, setZoom] = useState<number>(1);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const nodeMap = useMemo(() => {
    const map = new Map<number, StateTreeNode>();
    for (const n of nodes) map.set(n.id, n);
    return map;
  }, [nodes]);

  const bestPathSet = useMemo(() => new Set(bestPathNodeIds), [bestPathNodeIds]);

  useEffect(() => {
    if (!nodeMap.has(selectedId)) {
      setSelectedId(rootId);
    }
  }, [nodeMap, rootId, selectedId]);

  useEffect(() => {
    setCollapsedIds(new Set());
  }, [rootId, mode, nodes.length]);

  const getEffectiveStatus = (node: StateTreeNode): BTNodeStatus | BBNodeStatus => {
    if (liveStatuses && liveStatuses[node.id]) {
      return liveStatuses[node.id];
    }
    return node.status;
  };

  // Compute deterministic tidy tree layout using subtree widths
  const layout = useMemo(() => {
    const positioned: PositionedNode[] = [];
    const edges: { from: PositionedNode; to: PositionedNode; onBest: boolean }[] = [];
    const widths = new Map<number, number>();

    const getVisibleChildren = (id: number): number[] => {
      if (collapsedIds.has(id)) return [];
      const n = nodeMap.get(id);
      if (!n) return [];
      return n.childrenIds.filter(
        (cid) =>
          nodeMap.has(cid) &&
          (!visibleNodeIds || visibleNodeIds.has(cid)) &&
          (!focusBestOnly || bestPathSet.has(cid))
      );
    };

    const measureWidth = (id: number): number => {
      const children = getVisibleChildren(id);
      if (children.length === 0) {
        widths.set(id, NODE_W);
        return NODE_W;
      }
      let sum = 0;
      for (let i = 0; i < children.length; i++) {
        sum += measureWidth(children[i]);
        if (i < children.length - 1) sum += H_GAP;
      }
      const w = Math.max(NODE_W, sum);
      widths.set(id, w);
      return w;
    };

    const posMap = new Map<number, PositionedNode>();

    const assign = (id: number, leftX: number, depth: number) => {
      const node = nodeMap.get(id);
      if (!node) return;
      const w = widths.get(id) ?? NODE_W;
      const cx = leftX + w / 2;
      const cy = depth * (NODE_H + V_GAP);
      const item: PositionedNode = {
        node,
        x: cx,
        y: cy,
        effectiveStatus: getEffectiveStatus(node),
      };
      positioned.push(item);
      posMap.set(id, item);

      const children = getVisibleChildren(id);
      if (children.length === 0) return;

      let totalChildWidth = 0;
      for (let i = 0; i < children.length; i++) {
        totalChildWidth += widths.get(children[i]) ?? NODE_W;
        if (i < children.length - 1) totalChildWidth += H_GAP;
      }

      let cursorX = cx - totalChildWidth / 2;
      for (const cid of children) {
        const cw = widths.get(cid) ?? NODE_W;
        assign(cid, cursorX, depth + 1);
        const childPos = posMap.get(cid);
        if (childPos) {
          edges.push({
            from: item,
            to: childPos,
            onBest:
              !liveStatuses && bestPathSet.has(id) && bestPathSet.has(cid),
          });
        }
        cursorX += cw + H_GAP;
      }
    };

    if (nodeMap.has(rootId)) {
      measureWidth(rootId);
      assign(rootId, 0, 0);
    }

    let minX = 0;
    let maxX = NODE_W;
    let maxY = NODE_H;
    for (const p of positioned) {
      minX = Math.min(minX, p.x - NODE_W / 2);
      maxX = Math.max(maxX, p.x + NODE_W / 2);
      maxY = Math.max(maxY, p.y + NODE_H);
    }

    return {
      positioned,
      edges,
      width: Math.max(320, maxX - minX + 120),
      height: Math.max(260, maxY + 120),
      offsetX: -minX + 60,
      offsetY: 48,
    };
  }, [nodeMap, rootId, collapsedIds, visibleNodeIds, liveStatuses, bestPathSet, focusBestOnly]);

  const centerRoot = (targetZoom: number) => {
    const el = containerRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      const scaledW = layout.width * targetZoom;
      el.scrollLeft = Math.max(0, (scaledW - el.clientWidth) / 2);
      el.scrollTop = 0;
    });
  };

  const handleFitView = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const scaleX = (rect.width - 48) / layout.width;
    const scaleY = (rect.height - 48) / layout.height;
    // Clamp minimum zoom to keep text readable; users can scroll freely for wide trees.
    const nextZoom = Number(Math.max(0.55, Math.min(1.1, Math.min(scaleX, scaleY))).toFixed(2));
    setZoom(nextZoom);
    centerRoot(nextZoom);
  };

  const handleResetZoom = () => {
    setZoom(1);
    centerRoot(1);
  };

  useEffect(() => {
    // Default to readable 100% centered on root when trees are wide, or fit neatly when small.
    const el = containerRef.current;
    if (!el) return;
    const fitsComfortably = layout.width <= el.clientWidth && layout.height <= el.clientHeight;
    const nextZoom = fitsComfortably ? 1 : 0.85;
    setZoom(nextZoom);
    centerRoot(nextZoom);
  }, [rootId, nodes.length, mode, focusBestOnly]);

  const toggleCollapse = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const el = containerRef.current;
    if (!el) return;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const el = containerRef.current;
    if (!el) return;
    el.scrollLeft = dragStartRef.current.scrollLeft - (e.clientX - dragStartRef.current.x);
    el.scrollTop = dragStartRef.current.scrollTop - (e.clientY - dragStartRef.current.y);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const selectedNode = nodeMap.get(selectedId) ?? nodeMap.get(rootId) ?? null;

  const selectedPath = useMemo(() => {
    const path: StateTreeNode[] = [];
    let cursor = selectedNode;
    while (cursor) {
      path.push(cursor);
      cursor = cursor.parentId !== null ? nodeMap.get(cursor.parentId) ?? null : null;
    }
    return path.reverse();
  }, [selectedNode, nodeMap]);

  const selectedPathSet = useMemo(() => new Set(selectedPath.map((p) => p.id)), [selectedPath]);

  const legendItems =
    mode === 'backtracking'
      ? [
          { fill: '#F1F5F9', stroke: '#94A3B8', label: 'Unvisited' },
          { fill: '#EFF6FF', stroke: '#2563EB', label: 'Exploring' },
          { fill: '#DCFCE7', stroke: '#16A34A', label: 'Solution path' },
          { fill: '#FEF2F2', stroke: '#DC2626', label: 'Dead end' },
          { fill: '#FFFBEB', stroke: '#D97706', label: 'Backtracked' },
        ]
      : [
          { fill: '#F1F5F9', stroke: '#94A3B8', label: 'Unvisited' },
          { fill: '#EFF6FF', stroke: '#2563EB', label: 'Exploring' },
          { fill: '#F0FDF4', stroke: '#16A34A', label: 'Promising' },
          { fill: '#FEF2F2', stroke: '#DC2626', label: 'Pruned' },
          { fill: '#FEF3C7', stroke: '#CA8A04', label: 'Best solution' },
          { fill: '#F5F3FF', stroke: '#7C3AED', label: 'Terminal' },
        ];

  const expandAll = () => setCollapsedIds(new Set());
  const collapseBelowRoot = () => {
    const toCollapse = new Set<number>();
    for (const n of nodes) {
      if (n.depth >= 1 && n.childrenIds.length > 0) toCollapse.add(n.id);
    }
    setCollapsedIds(toCollapse);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Main Scrollable SVG Tree Canvas */}
      <div className="xl:col-span-8 bg-white border border-[#E2E8F0] rounded-xl overflow-hidden flex flex-col shadow-sm">
        {/* Legend + Controls Toolbar */}
        <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#475569]">
            {legendItems.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className="w-3 h-3 rounded-sm border-2"
                  style={{ backgroundColor: item.fill, borderColor: item.stroke }}
                  aria-hidden="true"
                />
                {item.label}
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {bestPathNodeIds.length > 0 && !liveStatuses && (
              <button
                type="button"
                onClick={() => setFocusBestOnly((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  focusBestOnly
                    ? mode === 'branch-bound'
                      ? 'bg-[#FEF3C7] border-[#CA8A04] text-[#713F12]'
                      : 'bg-[#DCFCE7] border-[#16A34A] text-[#14532D]'
                    : 'bg-white border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9]'
                }`}
              >
                {focusBestOnly ? 'Showing Best Path' : 'Best Path Only'}
              </button>
            )}
            <button
              type="button"
              onClick={expandAll}
              title="Expand all branches"
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9] rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Expand
            </button>
            <button
              type="button"
              onClick={collapseBelowRoot}
              title="Collapse deeper branches"
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9] rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              Compact
            </button>
            <button
              type="button"
              onClick={handleFitView}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9] rounded-md transition-colors whitespace-nowrap"
            >
              Fit to Screen
            </button>
            <button
              type="button"
              onClick={handleResetZoom}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9] rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Zoom
            </button>

            <div className="flex items-center gap-1 ml-auto">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
                aria-label="Zoom out"
                className="p-1.5 bg-white border border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9] rounded-md transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="font-mono text-xs text-[#172033] font-medium w-12 text-center tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                aria-label="Zoom in"
                className="p-1.5 bg-white border border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9] rounded-md transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {truncated && (
          <div className="px-4 py-2 bg-[#FFFBEB] border-b border-[#FDE68A] text-xs text-[#92400E]">
            Displaying the first {nodes.length} generated nodes for responsive rendering. The underlying search continued beyond the tree display cap.
          </div>
        )}

        {/* Independently scrollable & draggable SVG stage */}
        <div
          ref={containerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className={`relative w-full ${heightClass} bg-[#F8FAFC] overflow-auto ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <svg
            width={Math.round(layout.width * zoom)}
            height={Math.round(layout.height * zoom)}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="block"
            role="img"
            aria-label={`${mode === 'backtracking' ? 'Backtracking' : 'Branch and Bound'} state space tree`}
          >
            <g transform={`translate(${layout.offsetX}, ${layout.offsetY})`}>
              {/* Parent-child bezier edges */}
              {layout.edges.map(({ from, to, onBest }) => {
                const x1 = from.x;
                const y1 = from.y + NODE_H;
                const x2 = to.x;
                const y2 = to.y;
                const midY = (y1 + y2) / 2;
                const onSelectedPath =
                  selectedPathSet.has(from.node.id) && selectedPathSet.has(to.node.id);
                const strokeColor = onBest
                  ? mode === 'branch-bound'
                    ? '#CA8A04'
                    : '#16A34A'
                  : onSelectedPath
                    ? '#2563EB'
                    : to.effectiveStatus === 'pruned' || to.effectiveStatus === 'dead_end'
                      ? '#EF4444'
                      : '#94A3B8';

                return (
                  <path
                    key={`edge-${from.node.id}-${to.node.id}`}
                    d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={onBest ? 3.2 : onSelectedPath ? 2.6 : 1.8}
                    strokeDasharray={to.effectiveStatus === 'pruned' ? '5 4' : undefined}
                  />
                );
              })}

              {/* Nodes */}
              {layout.positioned.map(({ node, x, y, effectiveStatus }) => {
                const meta = getNodeStatusMeta(effectiveStatus);
                const isSelected = node.id === selectedId;
                const isActive = activeNodeId === node.id;
                const isCollapsed = collapsedIds.has(node.id);
                const hasChildren = node.childrenIds.some(
                  (cid) => nodeMap.has(cid) && (!visibleNodeIds || visibleNodeIds.has(cid))
                );

                return (
                  <g
                    key={`node-${node.id}`}
                    transform={`translate(${x - NODE_W / 2}, ${y})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedId(node.id);
                    }}
                    className="cursor-pointer"
                  >
                    {(isSelected || isActive) && (
                      <rect
                        x={-5}
                        y={-5}
                        width={NODE_W + 10}
                        height={NODE_H + 10}
                        rx={14}
                        fill="none"
                        stroke={isActive ? '#7C3AED' : '#2563EB'}
                        strokeWidth={2.6}
                      />
                    )}
                    <rect
                      x={0}
                      y={0}
                      width={NODE_W}
                      height={NODE_H}
                      rx={10}
                      fill={meta.fill}
                      stroke={meta.stroke}
                      strokeWidth={node.isOnBestPath && !liveStatuses ? 2.5 : 1.6}
                    />
                    <text
                      x={10}
                      y={21}
                      fill={meta.text}
                      fontSize={12}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={600}
                    >
                      #{node.id} · depth {node.depth}
                    </text>
                    {node.groupSize > 0 ? (
                      <text
                        x={10}
                        y={41}
                        fill={meta.text}
                        fontSize={11.5}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        sz {node.groupSize} · s = {node.currentScore}
                      </text>
                    ) : (
                      <text
                        x={10}
                        y={41}
                        fill={meta.text}
                        fontSize={11.5}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        Root · {node.remainingTiles} tiles
                      </text>
                    )}
                    <text
                      x={10}
                      y={60}
                      fill={meta.text}
                      fontSize={11}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={500}
                      opacity={0.92}
                    >
                      {mode === 'branch-bound' && node.upperBound !== null
                        ? `UB ${node.upperBound} · max ${node.estimatedTotal}`
                        : meta.label}
                    </text>

                    {hasChildren && (
                      <foreignObject
                        x={NODE_W / 2 - 12}
                        y={NODE_H - 11}
                        width={24}
                        height={24}
                      >
                        <button
                          type="button"
                          onClick={(e) => toggleCollapse(node.id, e)}
                          aria-label={isCollapsed ? 'Expand children' : 'Collapse children'}
                          className="w-6 h-6 rounded-full bg-white border border-[#94A3B8] text-[#172033] hover:bg-[#EFF6FF] hover:border-[#2563EB] flex items-center justify-center mx-auto shadow-sm"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </foreignObject>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
        <div className="px-4 py-2 border-t border-[#E2E8F0] bg-[#F8FAFC] text-[11px] text-[#64748B]">
          Drag or use scrollbars to pan · Use Zoom controls for readability · Click any node to inspect its board and path
        </div>
      </div>

      {/* Node Inspector Side Panel */}
      <aside className="xl:col-span-4 bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-5 shadow-sm">
        {selectedNode ? (
          <>
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E2E8F0]">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#172033]">
                  Node #{selectedNode.id}
                  {selectedNode.parentId === null ? ' (Initial Board)' : ''}
                </h3>
                <p className="text-xs text-[#64748B] font-mono mt-0.5 tabular-nums">
                  {selectedNode.parentId !== null ? (
                    <>
                      Parent{' '}
                      <button
                        type="button"
                        onClick={() => setSelectedId(selectedNode.parentId!)}
                        className="text-[#2563EB] hover:text-[#1D4ED8] underline underline-offset-2"
                      >
                        #{selectedNode.parentId}
                      </button>{' '}
                      ·{' '}
                    </>
                  ) : (
                    'Root · '
                  )}
                  Depth {selectedNode.depth} · {selectedNode.remainingTiles} tiles left
                </p>
              </div>
              <span
                className="text-xs font-medium px-2.5 py-0.5 rounded border whitespace-nowrap"
                style={{
                  color: getNodeStatusMeta(getEffectiveStatus(selectedNode)).text,
                  backgroundColor: getNodeStatusMeta(getEffectiveStatus(selectedNode)).fill,
                  borderColor: getNodeStatusMeta(getEffectiveStatus(selectedNode)).stroke,
                }}
              >
                {getNodeStatusMeta(getEffectiveStatus(selectedNode)).label}
              </span>
            </div>

            <div>
              <div className="text-xs font-medium text-[#475569] mb-2">
                Board State at Node #{selectedNode.id}
              </div>
              <div className="overflow-x-auto pb-1">
                <BoardGrid
                  board={selectedNode.board}
                  compact
                  showCoordinates
                  emptyMessage="Empty (Goal State)"
                />
              </div>
            </div>

            {selectedNode.parentId !== null && (
              <div className="pt-4 border-t border-[#E2E8F0] space-y-1.5 text-xs">
                <div className="text-[#64748B] font-medium">Action Leading Here</div>
                <div className="text-[#172033] flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    Removed{' '}
                    <span className="font-mono font-semibold tabular-nums">
                      {selectedNode.groupSize}
                    </span>{' '}
                    {selectedNode.selectedColour
                      ? getTileStyle(selectedNode.selectedColour).name
                      : ''}{' '}
                    tiles
                  </span>
                  <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                  <span className="font-mono font-semibold text-[#15803D] tabular-nums">
                    +{selectedNode.moveScore} pts
                  </span>
                </div>
                {selectedNode.selectedCells.length > 0 && (
                  <div className="font-mono text-[11px] text-[#64748B]">
                    Coords:{' '}
                    {selectedNode.selectedCells
                      .slice(0, 8)
                      .map(([r, c]) => `(${r},${c})`)
                      .join(', ')}
                    {selectedNode.selectedCells.length > 8 ? ' …' : ''}
                  </div>
                )}
              </div>
            )}

            {mode === 'branch-bound' && selectedNode.upperBound !== null && (
              <div className="pt-4 border-t border-[#E2E8F0] space-y-3 text-xs">
                <div className="font-medium text-[#172033]">
                  Upper Bound Calculation
                </div>
                <div className="space-y-1.5 font-mono text-[12px] text-[#475569] tabular-nums">
                  <div className="flex justify-between">
                    <span>Current Score (g)</span>
                    <span className="text-[#172033] font-medium">{selectedNode.currentScore}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Remaining UB (h)</span>
                    <span className="text-[#172033] font-medium">{selectedNode.upperBound}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-[#E2E8F0] font-semibold">
                    <span>Estimated Max (g + h)</span>
                    <span className="text-[#B45309]">{selectedNode.estimatedTotal}</span>
                  </div>
                  {selectedNode.bestScoreAtVisit !== null && (
                    <div className="flex justify-between text-[#64748B]">
                      <span>Best Score at Check</span>
                      <span>{selectedNode.bestScoreAtVisit}</span>
                    </div>
                  )}
                </div>

                {selectedNode.upperBoundBreakdown &&
                  Object.keys(selectedNode.upperBoundBreakdown).length > 0 && (
                    <div className="pt-2 space-y-1 text-[11px] font-mono text-[#64748B]">
                      {Object.entries(selectedNode.upperBoundBreakdown).map(
                        ([colId, info]) => {
                          const ts = getTileStyle(Number(colId));
                          return (
                            <div key={colId} className="flex justify-between tabular-nums">
                              <span>
                                {ts.shortLabel} ({ts.name}): {info.count} tiles
                              </span>
                              <span>
                                {info.count >= 2
                                  ? `(${info.count}−2)² = ${info.maxGroupScore}`
                                  : '0 (isolated)'}
                              </span>
                            </div>
                          );
                        }
                      )}
                      {selectedNode.bonusUpperBound ? (
                        <div className="flex justify-between tabular-nums text-[#B45309] font-medium">
                          <span>Completion Bonus UB</span>
                          <span>+{selectedNode.bonusUpperBound}</span>
                        </div>
                      ) : null}
                    </div>
                  )}

                {selectedNode.prunedReason && (
                  <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs leading-relaxed">
                    Pruned: {selectedNode.prunedReason}
                  </div>
                )}
              </div>
            )}

            <div className="pt-4 border-t border-[#E2E8F0] space-y-2">
              <div className="text-xs font-medium text-[#475569]">
                Connecting Path ({selectedPath.length} node{selectedPath.length === 1 ? '' : 's'})
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                {selectedPath.map((p, idx) => (
                  <React.Fragment key={p.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className={`px-2 py-0.5 rounded border transition-colors tabular-nums ${
                        p.id === selectedNode.id
                          ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8] font-semibold'
                          : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155] hover:border-[#2563EB]'
                      }`}
                    >
                      #{p.id}
                    </button>
                    {idx < selectedPath.length - 1 && (
                      <span className="text-[#94A3B8]">→</span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>

            {selectedNode.childrenIds.length > 0 && (
              <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                <div className="text-xs font-medium text-[#475569]">
                  Child Moves ({selectedNode.childrenIds.length})
                </div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {selectedNode.childrenIds
                    .map((cid) => nodeMap.get(cid))
                    .filter((c): c is StateTreeNode => Boolean(c))
                    .map((c) => {
                      const cm = getNodeStatusMeta(getEffectiveStatus(c));
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedId(c.id)}
                          style={{ borderColor: cm.stroke, backgroundColor: cm.fill, color: cm.text }}
                          className="px-2 py-0.5 rounded border hover:brightness-95 transition-all tabular-nums"
                        >
                          #{c.id} (sz {c.groupSize} · s={c.currentScore})
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-[#64748B]">Select a node to inspect its state.</p>
        )}
      </aside>
    </div>
  );
}
