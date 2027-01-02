import { Board, Coordinate } from '../../shared/types.ts';
import { getTileStyle } from '../lib/colours.ts';

interface BoardGridProps {
  board: Board;
  highlightCells?: Coordinate[];
  highlightDiagonalCells?: Coordinate[];
  highlightTone?: 'select' | 'backtrack' | 'remove' | 'valid' | 'invalid' | 'optimal';
  showCoordinates?: boolean;
  showLabels?: boolean;
  compact?: boolean;
  editable?: boolean;
  animateSettle?: boolean;
  animateShift?: boolean;
  settleKey?: string | number;
  highlightEmptyCols?: number[];
  onCellClick?: (row: number, col: number) => void;
  onCellHover?: (row: number, col: number) => void;
  onBoardLeave?: () => void;
  emptyMessage?: string;
}

export function BoardGrid({
  board,
  highlightCells = [],
  highlightDiagonalCells = [],
  highlightTone = 'select',
  showCoordinates = true,
  showLabels = true,
  compact = false,
  editable = false,
  animateSettle = false,
  animateShift = false,
  settleKey,
  highlightEmptyCols = [],
  onCellClick,
  onCellHover,
  onBoardLeave,
  emptyMessage = 'Board Cleared',
}: BoardGridProps) {
  const rows = board.length;
  const cols = rows > 0 ? board[0].length : 0;

  const highlightSet = new Set(highlightCells.map(([r, c]) => `${r},${c}`));
  const diagonalSet = new Set(highlightDiagonalCells.map(([r, c]) => `${r},${c}`));
  const emptyColSet = new Set(highlightEmptyCols);
  const isBoardAllEmpty = board.every((row) => row.every((v) => v === 0));

  const isLarge = cols >= 7 || rows >= 7;

  const cellWidthClass = compact
    ? cols >= 7
      ? 'w-6'
      : cols >= 6
        ? 'w-7'
        : 'w-8'
    : isLarge
      ? 'w-9 xl:w-10'
      : cols >= 5
        ? 'w-12'
        : 'w-14';

  const cellSizeClass = compact
    ? cols >= 7
      ? 'w-6 h-6 text-[9px]'
      : cols >= 6
        ? 'w-7 h-7 text-[10px]'
        : 'w-8 h-8 text-[11px]'
    : isLarge
      ? 'w-9 h-9 xl:w-10 xl:h-10 text-[11px] xl:text-xs'
      : cols >= 5
        ? 'w-12 h-12 text-sm'
        : 'w-14 h-14 text-sm';

  const gapClass = isLarge || compact ? 'gap-1' : 'gap-1.5';
  const framePadClass = isLarge || compact ? 'p-2' : 'p-2.5';
  const headerPadClass = isLarge || compact ? 'pl-[30px]' : 'pl-[34px]';

  const getHighlightClass = () => {
    switch (highlightTone) {
      case 'backtrack':
        return 'ring-2 ring-[#D97706] ring-offset-2 ring-offset-[#F1F5F9] scale-[1.03] z-10';
      case 'remove':
        return 'ring-2 ring-[#DC2626] animate-tile-pop z-10';
      case 'valid':
        return 'ring-2 ring-[#16A34A] ring-offset-2 ring-offset-[#F1F5F9] scale-[1.03] z-10';
      case 'optimal':
        return 'ring-2 ring-[#CA8A04] ring-offset-2 ring-offset-[#F1F5F9] scale-[1.03] z-10';
      case 'invalid':
        return 'ring-2 ring-[#DC2626] ring-offset-2 ring-offset-[#F1F5F9] z-10';
      case 'select':
      default:
        return 'ring-2 ring-[#172033] ring-offset-2 ring-offset-[#F1F5F9] scale-[1.04] z-10';
    }
  };

  return (
    <div
      className="inline-flex flex-col items-start select-none"
      onMouseLeave={onBoardLeave}
    >
      {showCoordinates && cols > 0 && (
        <div className={`flex items-center ${gapClass} mb-1.5 ${headerPadClass}`}>
          {Array.from({ length: cols }).map((_, c) => (
            <div
              key={`col-${c}`}
              className={`${cellWidthClass} text-center font-mono text-[11px] tabular-nums ${
                emptyColSet.has(c) ? 'text-[#DC2626] font-semibold' : 'text-[#64748B]'
              }`}
            >
              c{c}
            </div>
          ))}
        </div>
      )}

      <div className={`relative ${framePadClass} bg-[#F1F5F9] rounded-xl border border-[#CBD5E1]`}>
        <div className={`flex flex-col ${gapClass}`}>
          {board.map((row, r) => (
            <div key={`row-${r}`} className={`flex items-center ${gapClass}`}>
              {showCoordinates && (
                <div className="w-5 pr-1 text-right font-mono text-[11px] text-[#64748B] tabular-nums shrink-0">
                  r{r}
                </div>
              )}
              {row.map((cell, c) => {
                const key = `${r},${c}`;
                const isHighlighted = highlightSet.has(key);
                const isDiagonal = diagonalSet.has(key);
                const isEmptyCol = emptyColSet.has(c);
                const interactive = editable || Boolean(onCellClick);

                if (cell === 0) {
                  const isRemovedGhost = highlightTone === 'remove' && isHighlighted;
                  return (
                    <button
                      key={`cell-${r}-${c}-${settleKey ?? 's'}`}
                      type="button"
                      disabled={!interactive}
                      onClick={() => onCellClick?.(r, c)}
                      onMouseEnter={() => onCellHover?.(r, c)}
                      aria-label={
                        isRemovedGhost
                          ? `Removed tile at row ${r}, column ${c}`
                          : `Empty cell at row ${r}, column ${c}`
                      }
                      className={`${cellSizeClass} rounded-lg border border-dashed transition-all ${
                        isRemovedGhost
                          ? 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B] text-xs font-mono font-semibold flex items-center justify-center'
                          : isEmptyCol
                            ? 'border-[#DC2626]/60 bg-[#FEF2F2] text-[#DC2626]/70 text-[10px] font-mono flex items-center justify-center'
                            : 'border-[#CBD5E1] bg-white/80'
                      } ${
                        interactive
                          ? 'hover:border-[#2563EB] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]'
                          : 'cursor-default'
                      }`}
                    >
                      {isRemovedGhost ? '×' : isEmptyCol ? '0' : null}
                    </button>
                  );
                }

                const style = getTileStyle(cell);
                return (
                  <button
                    key={`cell-${r}-${c}-${settleKey ?? 's'}`}
                    type="button"
                    disabled={!interactive}
                    onClick={() => onCellClick?.(r, c)}
                    onMouseEnter={() => onCellHover?.(r, c)}
                    aria-label={`${style.name} tile (colour ${cell}) at row ${r}, column ${c}`}
                    style={{
                      backgroundColor: style.bg,
                      borderColor: style.border,
                      color: style.text,
                    }}
                    className={`${cellSizeClass} relative flex flex-col items-center justify-center rounded-lg border font-mono font-semibold shadow-sm transition-all duration-150 ${
                      animateSettle ? 'animate-tile-settle' : animateShift ? 'animate-tile-shift' : ''
                    } ${
                      isHighlighted
                        ? getHighlightClass()
                        : isDiagonal
                          ? 'ring-2 ring-dashed ring-[#DC2626] ring-offset-2 ring-offset-[#F1F5F9] opacity-80'
                          : ''
                    } ${
                      interactive
                        ? 'cursor-pointer hover:brightness-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#172033]'
                        : 'cursor-default'
                    }`}
                  >
                    {showLabels && (
                      <span className="leading-none tracking-tight">
                        {style.shortLabel}
                      </span>
                    )}
                    {!compact && showLabels && (
                      <span className="text-[9px] font-normal opacity-90 leading-none mt-0.5 tabular-nums">
                        {cell}
                      </span>
                    )}
                    {isDiagonal && (
                      <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#DC2626] text-white text-[9px] leading-none flex items-center justify-center font-sans font-bold shadow">
                        ×
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {isBoardAllEmpty && !editable && highlightTone !== 'remove' && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#F0FDF4]/92 rounded-xl backdrop-blur-[2px] border border-[#BBF7D0]">
            <div className="text-center px-3">
              <p className="text-sm font-semibold text-[#15803D]">{emptyMessage}</p>
              <p className="text-xs text-[#166534] mt-0.5">0 tiles remaining</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
