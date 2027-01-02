import { useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Play,
  RotateCcw,
} from 'lucide-react';
import { Board, Coordinate, PuzzlePayload, TileGroup } from '../../shared/types.ts';
import { BoardGrid } from '../components/BoardGrid.tsx';
import { api } from '../lib/api.ts';
import { getTileStyle } from '../lib/colours.ts';

interface ProblemMappingPageProps {
  puzzle: PuzzlePayload;
  validGroups: TileGroup[];
}

interface MovePreviewState {
  group: TileGroup;
  moveScore: number;
  beforeBoard: Board;
  removedBoard: Board;
  settledBoard: Board;
}

const DEMO_INITIAL: Board = [
  [2, 3, 2, 1],
  [1, 2, 2, 3],
  [3, 1, 2, 1],
  [1, 3, 2, 3],
];

const DEMO_GROUP_CELLS: Coordinate[] = [
  [0, 2],
  [1, 1],
  [1, 2],
  [2, 2],
  [3, 2],
];

const DEMO_DIAGONAL_CELLS: Coordinate[] = [[0, 0]];

const DEMO_REMOVED: Board = [
  [2, 3, 0, 1],
  [1, 0, 0, 3],
  [3, 1, 0, 1],
  [1, 3, 0, 3],
];

const DEMO_GRAVITY: Board = [
  [2, 0, 0, 1],
  [1, 3, 0, 3],
  [3, 1, 0, 1],
  [1, 3, 0, 3],
];

const DEMO_SHIFTED: Board = [
  [2, 0, 1, 0],
  [1, 3, 3, 0],
  [3, 1, 1, 0],
  [1, 3, 3, 0],
];

interface WalkthroughStage {
  step: number;
  shortTitle: string;
  title: string;
  summary: string;
  detail: string;
  board: Board;
  highlightCells?: Coordinate[];
  highlightDiagonalCells?: Coordinate[];
  highlightEmptyCols?: number[];
  highlightTone?: 'select' | 'backtrack' | 'remove' | 'valid' | 'invalid' | 'optimal';
  animateSettle?: boolean;
  animateShift?: boolean;
  badgeText: string;
  badgeTone: 'blue' | 'green' | 'red' | 'amber' | 'purple';
}

const WALKTHROUGH_STAGES: WalkthroughStage[] = [
  {
    step: 1,
    shortTitle: 'Initial Board',
    title: 'STEP 1 — Initial Board',
    summary: 'The puzzle is stored as a 2D integer matrix G[row][col] indexed from top-left (0, 0).',
    detail: 'Each non-zero number represents a tile colour (1 = Crimson, 2 = Cobalt, 3 = Emerald). Empty cells are stored as 0.',
    board: DEMO_INITIAL,
    badgeText: '4 × 4 Matrix · 16 tiles',
    badgeTone: 'blue',
  },
  {
    step: 2,
    shortTitle: 'Group Detection',
    title: 'STEP 2 — Connected Group Detection (BFS)',
    summary: 'Starting from (1, 2), Breadth-First Search visits only orthogonal neighbours (up, down, left, right) of the same colour.',
    detail: 'Selected coordinates: (0, 2), (1, 1), (1, 2), (2, 2), (3, 2) — size 5. Notice (0, 0) is also Cobalt (2), but it is only diagonally adjacent to (1, 1), so it is excluded.',
    board: DEMO_INITIAL,
    highlightCells: DEMO_GROUP_CELLS,
    highlightDiagonalCells: DEMO_DIAGONAL_CELLS,
    highlightTone: 'valid',
    badgeText: 'Group size = 5 · Score = (5 − 2)² = 9',
    badgeTone: 'green',
  },
  {
    step: 3,
    shortTitle: 'Tile Removal',
    title: 'STEP 3 — Tile Removal',
    summary: 'Every cell belonging to the selected connected group is replaced with 0.',
    detail: 'Removing these 5 tiles leaves a floating Emerald tile at (0, 1) and empties every cell in column c2.',
    board: DEMO_REMOVED,
    highlightCells: DEMO_GROUP_CELLS,
    highlightTone: 'remove',
    badgeText: '5 tiles set to 0 · +9 pts',
    badgeTone: 'red',
  },
  {
    step: 4,
    shortTitle: 'Gravity',
    title: 'STEP 4 — Gravity',
    summary: 'Each column is processed independently so remaining tiles fall straight down.',
    detail: 'In column c1, Emerald (3) drops from (0, 1) to (1, 1), preserving the top-to-bottom order [3, 1, 3]. Empty positions fill the top row.',
    board: DEMO_GRAVITY,
    highlightCells: [
      [1, 1],
      [2, 1],
      [3, 1],
    ],
    highlightEmptyCols: [2],
    highlightTone: 'select',
    animateSettle: true,
    badgeText: 'Column c2 is now completely empty',
    badgeTone: 'amber',
  },
  {
    step: 5,
    shortTitle: 'Column Shift',
    title: 'STEP 5 — Empty Column Shifting',
    summary: 'Fully empty column c2 is removed, and column c3 shifts left into c2.',
    detail: 'Matrix dimensions stay fixed at 4 × 4 by padding the rightmost column (c3) with zeros.',
    board: DEMO_SHIFTED,
    highlightCells: [
      [0, 2],
      [1, 2],
      [2, 2],
      [3, 2],
    ],
    highlightTone: 'select',
    animateShift: true,
    badgeText: 'c3 shifted left → c2',
    badgeTone: 'purple',
  },
  {
    step: 6,
    shortTitle: 'Updated State',
    title: 'STEP 6 — Updated State',
    summary: 'The settled 4 × 4 matrix becomes the next node in the Backtracking or Branch & Bound search tree.',
    detail: 'Shifting column c3 left created new orthogonal pairs across c1 and c2: Emerald (3) at (1,1)–(1,2), Crimson (1) at (2,1)–(2,2), and Emerald (3) at (3,1)–(3,2).',
    board: DEMO_SHIFTED,
    highlightCells: [
      [1, 1],
      [1, 2],
      [2, 1],
      [2, 2],
      [3, 1],
      [3, 2],
    ],
    highlightTone: 'valid',
    badgeText: '11 tiles left · 3 new valid groups',
    badgeTone: 'green',
  },
];

const BADGE_CLASSES: Record<WalkthroughStage['badgeTone'], string> = {
  blue: 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]',
  green: 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]',
  red: 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]',
  amber: 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]',
  purple: 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]',
};

const MAPPING_CARDS = [
  {
    term: 'Input',
    detail: 'A 2D integer grid G[R][C] of tile colours (1..K) and empty cells (0), plus optional completion bonus B.',
  },
  {
    term: 'Output',
    detail: 'A sequence of valid group removals, the resulting terminal board, total accumulated score, and search metrics.',
  },
  {
    term: 'State',
    detail: 'The current R × C board configuration after applying gravity and empty-column left shifts.',
  },
  {
    term: 'Variables',
    detail: 'grid G, rows R, columns C, distinct colours K, validGroups list, currentScore, bestScore, and depth d.',
  },
  {
    term: 'Parameters',
    detail: 'selectedGroup coordinates, groupSize n, tile colour c, and the current board state.',
  },
  {
    term: 'Constraints',
    detail: 'Only orthogonally connected same-colour groups with size n ≥ 2 are legal. Diagonal tiles do not connect.',
  },
  {
    term: 'Actions',
    detail: 'Set selected group cells to 0 → apply vertical gravity → shift remaining columns left past empty columns.',
  },
  {
    term: 'Goal State',
    detail: 'Backtracking: empty board (all 0s). Branch & Bound: terminal state (empty or no valid moves) with maximum score.',
  },
];

const MINI_INTRO_BOARD: Board = [
  [2, 2, 1],
  [2, 3, 1],
  [3, 3, 1],
];

export function ProblemMappingPage({ puzzle, validGroups }: ProblemMappingPageProps) {
  const [stageIdx, setStageIdx] = useState(0);
  const [hoveredGroupId, setHoveredGroupId] = useState<number | null>(null);
  const [preview, setPreview] = useState<MovePreviewState | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const stage = WALKTHROUGH_STAGES[stageIdx];

  const handleReplay = () => {
    setStageIdx(0);
  };

  const handleReset = () => {
    setStageIdx(0);
  };

  const cellToGroup = new Map<string, TileGroup>();
  for (const g of validGroups) {
    for (const [r, c] of g.cells) {
      cellToGroup.set(`${r},${c}`, g);
    }
  }

  const hoveredGroup = validGroups.find((g) => g.id === hoveredGroupId) ?? null;

  const distinctColourIds = Array.from(
    new Set(puzzle.board.flat().filter((v) => v > 0))
  ).sort((a, b) => a - b);

  const handleInspectMove = async (r: number, c: number) => {
    const g = cellToGroup.get(`${r},${c}`);
    if (!g) return;
    setPreviewLoading(true);
    try {
      const res = await api.previewMove(puzzle.board, r, c);
      setPreview(res);
    } catch {
      setPreview(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="space-y-10">
      <header className="space-y-2 pb-6 border-b border-[#E2E8F0]">
        <div className="text-xs font-medium text-[#2563EB]">Interactive Teaching Walkthrough</div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#172033]">
          Same Game Problem Mapping
        </h1>
        <p className="text-sm text-[#64748B] max-w-3xl leading-relaxed">
          Step through the board representation, BFS connected-component detection, tile removal, gravity, column shifting, and scoring rules at your own pace.
        </p>
      </header>

      {/* A. Introduction to the Puzzle */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <h2 className="font-display text-xl font-semibold text-[#172033]">
              A. Introduction to Same Game
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-semibold text-[#172033]">What it is</div>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  A single-player grid puzzle of coloured tiles where removing matching groups causes tiles above to fall and columns to collapse left.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-semibold text-[#172033]">The goal</div>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  Clear every tile (Backtracking) or find the move order that produces the highest total score (Branch &amp; Bound).
                </p>
              </div>
              <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-semibold text-[#172033]">Valid move</div>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  Any orthogonally connected group of 2 or more same-colour tiles. Isolated single tiles and diagonal links are invalid.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-semibold text-[#172033]">Scoring rule</div>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  Removing a group of <span className="font-mono text-[#172033]">n</span> tiles awards <span className="font-mono font-semibold text-[#2563EB]">(n − 2)²</span> points, summed across all moves.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col items-center justify-center p-5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
            <BoardGrid
              board={MINI_INTRO_BOARD}
              highlightCells={[
                [0, 0],
                [0, 1],
                [1, 0],
              ]}
              highlightTone="valid"
              compact
              showCoordinates
            />
            <p className="text-xs text-[#64748B] text-center">
              Example valid move: 3 Cobalt (B) tiles → <span className="font-mono font-semibold text-[#15803D]">(3 − 2)² = 1 pt</span>
            </p>
          </div>
        </div>
      </section>

      {/* B. Interactive 6-Step Move Walkthrough */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-sm space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#172033]">
              B. Interactive Move Walkthrough
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Use Previous and Next to walk through one complete move transition at your own pace. No auto-advance is enabled.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={stageIdx === 0}
              onClick={() => setStageIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-[#F1F5F9] disabled:opacity-40 border border-[#CBD5E1] text-sm font-medium text-[#172033] transition-colors whitespace-nowrap"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>
            <button
              type="button"
              disabled={stageIdx === WALKTHROUGH_STAGES.length - 1}
              onClick={() => setStageIdx((i) => Math.min(WALKTHROUGH_STAGES.length - 1, i + 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white text-sm font-medium transition-colors whitespace-nowrap"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#CBD5E1] text-sm font-medium text-[#172033] transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              Replay
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] text-sm font-medium text-[#475569] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Step selector bar */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {WALKTHROUGH_STAGES.map((s, idx) => {
            const active = idx === stageIdx;
            const done = idx < stageIdx;
            return (
              <button
                key={s.step}
                type="button"
                onClick={() => setStageIdx(idx)}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                  active
                    ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                    : done
                      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                      : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B] hover:border-[#CBD5E1] hover:text-[#172033]'
                }`}
              >
                <div className="font-mono text-[11px] font-semibold">Step {s.step}</div>
                <div className="text-xs font-medium truncate">{s.shortTitle}</div>
              </button>
            );
          })}
        </div>

        {/* Active Walkthrough Stage Display */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center pt-2">
          <div className="lg:col-span-6 flex flex-col items-center justify-center p-6 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-4">
            <BoardGrid
              board={stage.board}
              highlightCells={stage.highlightCells ?? []}
              highlightDiagonalCells={stage.highlightDiagonalCells ?? []}
              highlightEmptyCols={stage.highlightEmptyCols ?? []}
              highlightTone={stage.highlightTone ?? 'select'}
              animateSettle={Boolean(stage.animateSettle)}
              animateShift={Boolean(stage.animateShift)}
              settleKey={`walkthrough-${stage.step}`}
              showCoordinates
            />
            <span
              className={`text-xs font-mono font-medium px-3 py-1 rounded-md border tabular-nums ${BADGE_CLASSES[stage.badgeTone]}`}
            >
              {stage.badgeText}
            </span>
          </div>

          <div className="lg:col-span-6 space-y-5">
            <div className="space-y-2">
              <h3 className="font-display text-2xl font-bold text-[#172033]">
                {stage.title}
              </h3>
              <p className="text-sm text-[#172033] leading-relaxed font-medium">
                {stage.summary}
              </p>
              <p className="text-sm text-[#64748B] leading-relaxed">
                {stage.detail}
              </p>
            </div>

            {stage.step === 2 && (
              <div className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] space-y-1">
                <div className="font-semibold">Why diagonal tile (0, 0) is excluded</div>
                <p className="leading-relaxed">
                  BFS checks only 4 directions: <span className="font-mono">(r−1, c), (r+1, c), (r, c−1), (r, c+1)</span>. Cell <span className="font-mono">(0, 0)</span> touches <span className="font-mono">(1, 1)</span> only at a corner, so it is not part of the group.
                </p>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-medium text-[#64748B]">
                Matrix representation at Step {stage.step}
              </div>
              <pre className="p-4 rounded-lg bg-[#F1F5F9] border border-[#CBD5E1] font-mono text-xs text-[#172033] overflow-x-auto leading-relaxed tabular-nums">
{`grid[4][4] = [\n${stage.board
  .map((row, r) => `  [${row.join(', ')}]${r < 3 ? ',' : ''}   // row ${r}`)
  .join('\n')}\n]`}
              </pre>
            </div>
          </div>
        </div>
      </section>

      {/* C. Problem Mapping Cards */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#172033]">
            C. Problem Mapping
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Formal state-space components used by both the Backtracking and Branch &amp; Bound solvers.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {MAPPING_CARDS.map((card) => (
            <div
              key={card.term}
              className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-1.5 shadow-sm"
            >
              <div className="text-sm font-semibold text-[#2563EB]">{card.term}</div>
              <p className="text-xs text-[#475569] leading-relaxed">{card.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* D. Gravity and Empty Column Shift Rules (Exact bullet-only structure) */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] flex items-center justify-center text-[#2563EB]">
              <ArrowDown className="w-4 h-4" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#172033]">
              Gravity Rules
            </h2>
          </div>
          <ul className="space-y-2 text-sm text-[#475569] list-disc list-inside leading-relaxed">
            <li>Remove all tiles belonging to the selected connected group.</li>
            <li>Process each column independently.</li>
            <li>Move all remaining non-empty tiles downward.</li>
            <li>Preserve the relative vertical order of tiles.</li>
            <li>Fill empty positions at the top.</li>
          </ul>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] flex items-center justify-center text-[#7C3AED]">
              <ArrowLeft className="w-4 h-4" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#172033]">
              Empty Column Shift Rules
            </h2>
          </div>
          <ul className="space-y-2 text-sm text-[#475569] list-disc list-inside leading-relaxed">
            <li>Identify columns containing only empty cells.</li>
            <li>Remove all empty columns.</li>
            <li>Shift remaining non-empty columns to the left.</li>
            <li>Preserve the relative order of remaining columns.</li>
            <li>Maintain the board&apos;s defined matrix dimensions using empty cells where necessary.</li>
          </ul>
        </div>
      </section>

      {/* E. Scoring Explanation */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-sm space-y-5">
        <h2 className="font-display text-xl font-semibold text-[#172033]">
          E. Scoring Explanation
        </h2>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-6 space-y-3">
            <div className="p-5 rounded-xl bg-[#FEFCE8] border border-[#FDE047] font-mono text-base sm:text-lg font-semibold text-center text-[#854D0E]">
              Score = (Group Size − 2)²
            </div>
            <p className="text-sm text-[#475569] leading-relaxed">
              The total score is the sum of scores from all removed groups, plus any configured completion bonus
              {puzzle.scoring.completionBonus > 0 ? (
                <> (currently <span className="font-mono font-semibold text-[#854D0E]">+{puzzle.scoring.completionBonus} pts</span> when the board is completely cleared)</>
              ) : (
                <> (currently <span className="font-mono font-semibold text-[#172033]">0 pts</span> bonus)</>
              )}.
            </p>
          </div>

          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
              <div className="text-xs text-[#64748B]">Example 1</div>
              <div className="font-display text-lg font-semibold text-[#172033]">
                Removing 3 tiles
              </div>
              <div className="font-mono text-sm text-[#2563EB] tabular-nums">
                (3 − 2)² = 1 point
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
              <div className="text-xs text-[#64748B]">Example 2</div>
              <div className="font-display text-lg font-semibold text-[#172033]">
                Removing 5 tiles
              </div>
              <div className="font-mono text-sm text-[#7C3AED] tabular-nums">
                (5 − 2)² = 9 points
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Active Puzzle Live Inspector */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#172033]">
              Try on Your Active Board: {puzzle.name}
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Hover a connected group to inspect its coordinates or click any valid group to preview its removal, gravity, and column shift.
            </p>
          </div>
          {validGroups.length > 0 && (
            <button
              type="button"
              disabled={previewLoading}
              onClick={() => handleInspectMove(validGroups[0].cells[0][0], validGroups[0].cells[0][1])}
              className="px-3.5 py-2 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#CBD5E1] text-xs font-medium text-[#172033] transition-colors whitespace-nowrap"
            >
              {previewLoading ? 'Computing…' : 'Preview First Valid Group'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 flex flex-col items-center space-y-3">
            <div className="overflow-x-auto pb-1 max-w-full">
              <BoardGrid
                board={puzzle.board}
                highlightCells={hoveredGroup ? hoveredGroup.cells : []}
                highlightTone="valid"
                showCoordinates
                onCellClick={handleInspectMove}
                onCellHover={(r, c) => {
                  const g = cellToGroup.get(`${r},${c}`);
                  setHoveredGroupId(g ? g.id : null);
                }}
                onBoardLeave={() => setHoveredGroupId(null)}
              />
            </div>
            <div className="text-xs text-[#64748B] min-h-[18px] text-center">
              {hoveredGroup ? (
                <>
                  <strong className="text-[#172033]">{hoveredGroup.size}</strong>{' '}
                  {getTileStyle(hoveredGroup.colour).name} tiles ·{' '}
                  <span className="font-mono text-[#15803D] tabular-nums">
                    ({hoveredGroup.size} − 2)² = +{hoveredGroup.score} pts
                  </span>
                </>
              ) : (
                `${validGroups.length} valid moves available on this ${puzzle.rows}×${puzzle.cols} board.`
              )}
            </div>
          </div>

          <div className="lg:col-span-6 space-y-3">
            <pre className="p-4 rounded-lg bg-[#F1F5F9] border border-[#CBD5E1] font-mono text-xs text-[#172033] overflow-x-auto leading-relaxed tabular-nums">
{`grid[${puzzle.rows}][${puzzle.cols}] = [\n${puzzle.board
  .map((row, r) => `  [${row.join(', ')}]${r < puzzle.rows - 1 ? ',' : ''}   // row ${r}`)
  .join('\n')}\n]`}
            </pre>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#64748B]">
              {distinctColourIds.map((id) => {
                const ts = getTileStyle(id);
                return (
                  <span key={id} className="inline-flex items-center gap-1.5 font-mono">
                    <span
                      className="w-3 h-3 rounded-sm inline-block border"
                      style={{ backgroundColor: ts.bg, borderColor: ts.border }}
                      aria-hidden="true"
                    />
                    {id} = {ts.name} ({ts.shortLabel})
                  </span>
                );
              })}
              <span className="font-mono">0 = Empty</span>
            </div>
          </div>
        </div>

        {preview && (
          <div className="pt-5 border-t border-[#E2E8F0] grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] gap-4 items-center">
            <div className="space-y-2 text-center">
              <div className="text-xs font-medium text-[#475569]">1. Selected Group</div>
              <div className="flex justify-center overflow-x-auto">
                <BoardGrid
                  board={preview.beforeBoard}
                  highlightCells={preview.group.cells}
                  highlightTone="valid"
                  compact
                  showCoordinates
                />
              </div>
            </div>
            <ArrowRight className="w-5 h-5 text-[#94A3B8] hidden md:block mx-auto" />
            <div className="space-y-2 text-center">
              <div className="text-xs font-medium text-[#475569]">
                2. Removed (+{preview.moveScore} pts)
              </div>
              <div className="flex justify-center overflow-x-auto">
                <BoardGrid
                  board={preview.removedBoard}
                  highlightCells={preview.group.cells}
                  highlightTone="remove"
                  compact
                  showCoordinates
                />
              </div>
            </div>
            <ArrowRight className="w-5 h-5 text-[#94A3B8] hidden md:block mx-auto" />
            <div className="space-y-2 text-center">
              <div className="text-xs font-medium text-[#475569]">3. Gravity &amp; Shift</div>
              <div className="flex justify-center overflow-x-auto">
                <BoardGrid
                  board={preview.settledBoard}
                  compact
                  showCoordinates
                  animateSettle
                  settleKey={`${preview.group.id}-${preview.group.size}`}
                  emptyMessage="Cleared"
                />
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
