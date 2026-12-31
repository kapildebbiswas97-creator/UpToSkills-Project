import React, { useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Bell, ExternalLink, Home, LogOut, Menu, MessageSquare, Moon, Search, Sun } from 'lucide-react';
import { useAuthSession } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

interface InternsOSHeaderProps {
  title?: string;
  onMenuToggle?: () => void;
}

const INTERNS_OS_SEARCH_ITEMS = [
  { label: 'Dashboard', keywords: 'home overview metrics', to: '/interns-os/dashboard' },
  { label: 'Tasks & Deliverables', keywords: 'proof github milestones', to: '/interns-os/tasks' },
  { label: 'My Attendance', keywords: 'check-in leave logs', to: '/interns-os/attendance' },
  { label: 'My Ratings', keywords: 'evaluations mentor score', to: '/interns-os/ratings' },
  { label: 'My Certificates', keywords: 'credentials verification', to: '/interns-os/certificates' },
  { label: 'Meetings & Standups', keywords: 'google meet sync calls', to: '/interns-os/meetings' },
  { label: 'My Requests', keywords: 'leave tickets support', to: '/interns-os/requests' },
  { label: 'Interns OS AI Assistant', keywords: 'rag chat voice documents', to: '/interns-os/assistant' },
  { label: 'Cohort Team', keywords: 'people mentors roster', to: '/interns-os/team' },
  { label: 'Knowledge Base', keywords: 'guides handbook policies', to: '/interns-os/knowledge' },
  { label: 'Messages & Discussions', keywords: 'questions q&a forum', to: '/interns-os/discussions' },
  { label: 'Feed & Stream', keywords: 'social network posts', to: '/interns-os/social' },
  { label: 'Notice Board', keywords: 'announcements alerts', to: '/interns-os/notices' },
  { label: 'Notifications', keywords: 'inbox updates', to: '/interns-os/notifications' },
  { label: 'My Profile', keywords: 'account settings email', to: '/interns-os/profile' },
  { label: 'Tech News', keywords: 'updates milestones', to: '/interns-os/news' },
  { label: 'Opportunities & PPOs', keywords: 'jobs careers placement', to: '/interns-os/opportunities' }
];

const titleForPath = (pathname: string): string => {
  if (pathname === '/interns-os/dashboard') return 'Dashboard';
  if (pathname.startsWith('/interns-os/social')) return 'Feed & Stream';
  if (pathname.startsWith('/interns-os/tasks')) return 'Tasks';
  if (pathname.startsWith('/interns-os/attendance')) return 'My Attendance';
  if (pathname.startsWith('/interns-os/ratings')) return 'My Ratings';
  if (pathname.startsWith('/interns-os/certificates')) return 'My Certificates';
  if (pathname.startsWith('/interns-os/meetings')) return 'Meetings';
  if (pathname.startsWith('/interns-os/requests')) return 'My Requests';
  if (pathname.startsWith('/interns-os/assistant')) return 'Interns OS AI Assistant';
  if (pathname.startsWith('/interns-os/team')) return 'People';
  if (pathname.startsWith('/interns-os/knowledge')) return 'Knowledge Base';
  if (pathname.startsWith('/interns-os/opportunities')) return 'Opportunities';
  if (pathname.startsWith('/interns-os/notices')) return 'Notice Board';
  if (pathname.startsWith('/interns-os/profile')) return 'My Profile';
  if (pathname.startsWith('/interns-os/news')) return 'Tech News';
  if (pathname.startsWith('/interns-os/discussions')) return 'Messages & Discussions';
  return 'Interns OS';
};

export const InternsOSHeader: React.FC<InternsOSHeaderProps> = ({ title, onMenuToggle }) => {
  const { session } = useAuthSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [showNotifications, setShowNotifications] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const { theme, toggleTheme } = useTheme();
  const heading = title ?? titleForPath(location.pathname);
  const displayName = session?.name ?? 'Intern';

  const matchingRoutes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return INTERNS_OS_SEARCH_ITEMS.filter(item =>
      item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q)
    ).slice(0, 6);
  }, [searchQuery]);

  const handleSearchSelect = (to: string) => {
    setSearchOpen(false);
    setSearchQuery('');
    navigate(to);
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (matchingRoutes.length > 0) {
      handleSearchSelect(matchingRoutes[0].to);
    }
  };

  const handleLogout = async () => {
    const { apiClient } = await import('../../services/apiClient');
    await apiClient.logout();
    navigate('/', { replace: true });
  };

  return (
    <header className="site-chrome sticky top-0 z-30 flex h-[72px] items-center justify-between gap-2 border-b px-3 sm:px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
        <button type="button" onClick={onMenuToggle} aria-label="Open Interns OS navigation" className="rounded p-2 text-gray-300 hover:bg-[#1a1a1a] hover:text-white lg:hidden">
          <Menu className="h-5 w-5" />
        </button>
        <Link to="/" className="hidden items-center gap-1.5 rounded border border-[#30343a] px-3 py-2 text-xs font-semibold text-gray-200 hover:bg-[#161616] sm:inline-flex">
          <Home className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" /> Homepage
        </Link>
        <span className="truncate text-base font-bold text-white sm:ml-1 sm:text-lg">{heading}</span>
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-2.5">
        <div ref={searchContainerRef} className="relative hidden md:block">
          <form
            onSubmit={handleSearchSubmit}
            className="flex w-40 items-center gap-2 rounded border border-[#30343a] bg-[#111] px-2.5 py-2 text-xs text-gray-400 xl:w-52"
          >
            <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onBlur={(e) => {
                if (!searchContainerRef.current?.contains(e.relatedTarget as Node | null)) {
                  setSearchOpen(false);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearchOpen(false);
              }}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder="Jump to page..."
              aria-label="Search Interns OS"
              className="w-full min-w-0 bg-transparent text-xs text-white outline-none placeholder:text-gray-500"
            />
          </form>
          {searchOpen && searchQuery.trim().length > 0 && (
            <div
              role="listbox"
              aria-label="Interns OS quick navigation results"
              className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-[#30343a] bg-[#101010] p-1.5 shadow-2xl z-50"
            >
              {matchingRoutes.length > 0 ? (
                matchingRoutes.map(item => (
                  <button
                    key={item.to}
                    type="button"
                    role="option"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSearchSelect(item.to)}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-gray-200 hover:bg-[#1f2937] hover:text-white"
                  >
                    <span className="truncate">{item.label}</span>
                    <ArrowRight className="h-3 w-3 shrink-0 text-teal-400" aria-hidden="true" />
                  </button>
                ))
              ) : (
                <p className="px-3 py-2 text-xs text-gray-400">No matching Interns OS pages.</p>
              )}
            </div>
          )}
        </div>
        <Link to="/interns-os/assistant" aria-label="Open Interns OS AI Assistant" title="Interns OS AI Assistant" className="rounded p-2 text-gray-300 hover:bg-[#1a1a1a] hover:text-teal-300">
          <MessageSquare className="h-4 w-4" />
        </Link>
        <div className="relative">
          <button type="button" onClick={() => setShowNotifications(value => !value)} aria-expanded={showNotifications} aria-label="View notifications" className="rounded p-2 text-gray-300 hover:bg-[#1a1a1a] hover:text-white">
            <Bell className="h-4 w-4" />
          </button>
          {showNotifications && (
            <div className="absolute right-0 top-full mt-2 w-64 rounded-md border border-[#30343a] bg-[#101010] p-4 shadow-xl">
              <h2 className="text-xs font-bold text-white">Notifications</h2>
              <p className="mt-2 text-xs text-gray-400">No new notifications.</p>
              <Link to="/interns-os/notifications" onClick={() => setShowNotifications(false)} className="mt-3 inline-block text-xs text-teal-300 hover:underline">Open notification center</Link>
            </div>
          )}
        </div>
        <button type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title="Toggle theme" className="rounded p-2 text-gray-300 hover:bg-[#1a1a1a] hover:text-white">
          {theme === 'dark' ? <Moon className="h-4 w-4 text-blue-300" /> : <Sun className="h-4 w-4 text-amber-300" />}
        </button>
        <div className="hidden items-center gap-2 border-l border-[#30343a] pl-2 sm:flex">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-teal-500/40 bg-[#171717] text-xs font-bold text-teal-200">
            {displayName.trim().charAt(0).toUpperCase() || 'I'}
          </span>
          <span className="hidden max-w-28 truncate text-xs font-semibold text-white xl:block">{displayName}</span>
        </div>
        <button type="button" onClick={handleLogout} aria-label="Log out" title="Log out" className="rounded p-2 text-gray-400 hover:bg-[#1a1a1a] hover:text-red-300">
          <LogOut className="h-4 w-4" />
        </button>
        <Link to="/" aria-label="Return to public website" title="Public website" className="hidden rounded p-2 text-gray-400 hover:bg-[#1a1a1a] hover:text-white lg:block">
          <ExternalLink className="h-4 w-4" />
        </Link>
      </div>
    </header>
  );
};
