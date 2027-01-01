import { ReactNode, useState } from 'react';
import {
  BarChart3,
  GitBranch,
  Grid3X3,
  LayoutDashboard,
  Menu,
  Network,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { PuzzlePayload } from '../../shared/types.ts';

export type PageId =
  | 'dashboard'
  | 'problem'
  | 'backtracking'
  | 'branch-bound'
  | 'tree'
  | 'comparison';

interface NavItem {
  id: PageId;
  label: string;
  icon: typeof LayoutDashboard;
  group: string;
  activeAccent?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { id: 'problem', label: 'Problem Mapping', icon: Grid3X3, group: 'Overview' },
  {
    id: 'backtracking',
    label: 'Backtracking',
    icon: RotateCcw,
    group: 'Visualizers',
    activeAccent: 'text-[#2563EB]',
  },
  {
    id: 'branch-bound',
    label: 'Branch & Bound',
    icon: GitBranch,
    group: 'Visualizers',
    activeAccent: 'text-[#7C3AED]',
  },
  {
    id: 'tree',
    label: 'State Space Tree',
    icon: Network,
    group: 'Analysis',
    activeAccent: 'text-[#2563EB]',
  },
  {
    id: 'comparison',
    label: 'Algorithm Comparison',
    icon: BarChart3,
    group: 'Analysis',
    activeAccent: 'text-[#B45309]',
  },
];

interface AppShellProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  puzzle: PuzzlePayload | null;
  onQuickCompare: () => void;
  children: ReactNode;
}

export function AppShell({
  activePage,
  onNavigate,
  puzzle,
  onQuickCompare,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const activeNav = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];
  const groups = ['Overview', 'Visualizers', 'Analysis'];

  const handleSelect = (page: PageId) => {
    onNavigate(page);
    setDrawerOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 h-16 flex items-center border-b border-[#E2E8F0]">
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="font-display text-lg font-bold tracking-tight text-[#172033] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
        >
          Same Game Solver
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6" aria-label="Main navigation">
        {groups.map((group) => (
          <div key={group}>
            <div className="px-3 mb-2 text-xs font-medium text-[#64748B]">
              {group}
            </div>
            <div className="space-y-0.5">
              {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                const Icon = item.icon;
                const isActive = item.id === activePage;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                      isActive
                        ? 'bg-[#EFF6FF] text-[#172033]'
                        : 'text-[#475569] hover:text-[#172033] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? item.activeAccent ?? 'text-[#2563EB]' : 'text-[#64748B]'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {puzzle && (
        <div className="p-4 border-t border-[#E2E8F0] text-xs text-[#64748B] space-y-1 bg-[#F8FAFC]">
          <div className="font-medium text-[#172033] truncate">{puzzle.name}</div>
          <div className="font-mono text-[11px] text-[#64748B] tabular-nums">
            {puzzle.rows}×{puzzle.cols} · {puzzle.numColours} colour{puzzle.numColours === 1 ? '' : 's'}
            {puzzle.scoring.completionBonus > 0 ? ` · +${puzzle.scoring.completionBonus} bonus` : ''}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F9FC] text-[#172033] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-[#E2E8F0] z-30">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0F172A]/40"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[85vw] bg-white border-r border-[#E2E8F0] h-full flex flex-col z-10 shadow-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-3.5 right-3 p-2 rounded-lg text-[#475569] hover:text-[#172033] hover:bg-[#F1F5F9]"
            >
              <X className="w-4 h-4" />
            </button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur-sm border-b border-[#E2E8F0] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-[#475569] hover:text-[#172033] hover:bg-[#F1F5F9]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <button
                type="button"
                onClick={() => handleSelect('dashboard')}
                className="hidden sm:inline text-[#64748B] hover:text-[#172033] transition-colors whitespace-nowrap shrink-0"
              >
                Same Game Solver
              </button>
              <span className="hidden sm:inline text-[#CBD5E1]" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-[#172033] truncate">
                {activeNav.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={onQuickCompare}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 focus-visible:ring-offset-white"
            >
              <Play className="w-3.5 h-3.5" />
              Compare Both
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
