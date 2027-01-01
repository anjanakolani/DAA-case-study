import { BBNodeStatus, BTNodeStatus } from '../../shared/types.ts';

export interface TileStyle {
  id: number;
  name: string;
  shortLabel: string;
  bg: string;
  border: string;
  text: string;
  ring: string;
}

/**
 * Distinct, high-contrast Same Game tile palette tuned for a light canvas.
 * Includes short letter labels (A–F) so colour is never the sole differentiator.
 */
export const TILE_STYLES: Record<number, TileStyle> = {
  1: {
    id: 1,
    name: 'Crimson',
    shortLabel: 'A',
    bg: '#DC2626',
    border: '#B91C1C',
    text: '#FFFFFF',
    ring: '#FCA5A5',
  },
  2: {
    id: 2,
    name: 'Cobalt',
    shortLabel: 'B',
    bg: '#2563EB',
    border: '#1D4ED8',
    text: '#FFFFFF',
    ring: '#93C5FD',
  },
  3: {
    id: 3,
    name: 'Emerald',
    shortLabel: 'C',
    bg: '#059669',
    border: '#047857',
    text: '#FFFFFF',
    ring: '#6EE7B7',
  },
  4: {
    id: 4,
    name: 'Amber',
    shortLabel: 'D',
    bg: '#D97706',
    border: '#B45309',
    text: '#FFFFFF',
    ring: '#FCD34D',
  },
  5: {
    id: 5,
    name: 'Violet',
    shortLabel: 'E',
    bg: '#7C3AED',
    border: '#6D28D9',
    text: '#FFFFFF',
    ring: '#C4B5FD',
  },
  6: {
    id: 6,
    name: 'Teal',
    shortLabel: 'F',
    bg: '#0891B2',
    border: '#0E7490',
    text: '#FFFFFF',
    ring: '#67E8F9',
  },
};

export function getTileStyle(colourId: number): TileStyle {
  return (
    TILE_STYLES[colourId] ?? {
      id: colourId,
      name: `Colour ${colourId}`,
      shortLabel: String(colourId),
      bg: '#475569',
      border: '#334155',
      text: '#FFFFFF',
      ring: '#CBD5E1',
    }
  );
}

export interface NodeStatusMeta {
  label: string;
  fill: string;
  stroke: string;
  text: string;
}

export function getNodeStatusMeta(status: BTNodeStatus | BBNodeStatus): NodeStatusMeta {
  switch (status) {
    case 'exploring':
      return { label: 'Exploring', fill: '#EFF6FF', stroke: '#2563EB', text: '#1E3A8A' };
    case 'solution':
      return { label: 'Solution Path', fill: '#DCFCE7', stroke: '#16A34A', text: '#14532D' };
    case 'promising':
      return { label: 'Promising', fill: '#F0FDF4', stroke: '#16A34A', text: '#14532D' };
    case 'dead_end':
      return { label: 'Dead End', fill: '#FEF2F2', stroke: '#DC2626', text: '#7F1D1D' };
    case 'pruned':
      return { label: 'Pruned', fill: '#FEF2F2', stroke: '#DC2626', text: '#7F1D1D' };
    case 'backtracked':
      return { label: 'Backtracked', fill: '#FFFBEB', stroke: '#D97706', text: '#78350F' };
    case 'optimal':
      return { label: 'Best Solution', fill: '#FEF3C7', stroke: '#CA8A04', text: '#713F12' };
    case 'terminal':
      return { label: 'Terminal', fill: '#F5F3FF', stroke: '#7C3AED', text: '#4C1D95' };
    case 'unvisited':
    default:
      return { label: 'Unvisited', fill: '#F1F5F9', stroke: '#94A3B8', text: '#334155' };
  }
}

export function formatMs(ms: number): string {
  if (ms < 1) return `${ms.toFixed(3)} ms`;
  if (ms < 100) return `${ms.toFixed(2)} ms`;
  return `${ms.toFixed(1)} ms`;
}
