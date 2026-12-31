import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  Menu,
  X,
  GraduationCap,
  Briefcase,
  Trophy,
  Moon,
  Sun,
  Search,
  Bell,
  MessageSquare,
  LogIn,
  Coins,
  User,
  LogOut
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useAuthSession } from '../../context/AuthContext';
import { BrandLogo } from '../common/BrandLogo';
import { SkipLink } from '../common/SkipLink';

export const PublicHeader: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { session: user } = useAuthSession();

  const closeDropdowns = () => {
    setActiveDropdown(null);
    setUserDropdownOpen(false);
    setNotificationsOpen(false);
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeDropdowns();
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/homejobs?search=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  const handleLogout = async () => {
    const { apiClient } = await import('../../services/apiClient');
    await apiClient.logout();
    closeDropdowns();
    navigate('/');
  };

  return (
    <header className="site-chrome fixed top-0 left-0 right-0 z-40 h-[65px] border-b shadow-lg">
      <SkipLink />
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        {/* Brand Logo */}
        <Link to="/" className="flex items-center gap-2.5 shrink-0" onClick={closeDropdowns}>
          <BrandLogo className="w-[118px] sm:w-[145px]" priority />
        </Link>

        {/* Center Search Bar (Present when user is logged in or on larger viewports as in Screenshot 2) */}
        {user ? (
          <form
            onSubmit={handleSearchSubmit}
            className="hidden md:flex flex-1 max-w-md items-center relative"
          >
            <div className="relative w-full">
              <label htmlFor="header-search-input" className="sr-only">Search opportunities, profiles, and leagues</label>
              <input
                id="header-search-input"
                type="text"
                placeholder="Search for opportunities, profiles, leagues..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-[#1f2937]/90 border border-gray-700/80 text-xs sm:text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all shadow-inner"
              />
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            </div>
          </form>
        ) : (
          /* Desktop Navigation Links when guest */
          <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-1 xl:gap-2">
            {/* Leagues Dropdown */}
            <div className="relative" onMouseLeave={closeDropdowns}>
              <button
                type="button"
                aria-haspopup="true"
                aria-expanded={activeDropdown === 'leagues'}
                onClick={() => setActiveDropdown(activeDropdown === 'leagues' ? null : 'leagues')}
                className="flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-300 hover:text-white rounded-md hover:bg-gray-800/30 transition-colors"
              >
                <span>Leagues</span>
                <ChevronDown className="w-4 h-4 text-gray-400" aria-hidden="true" />
              </button>
              {activeDropdown === 'leagues' && (
                <div className="absolute top-full left-0 mt-1 w-56 rounded-xl bg-[#1f2937] border border-gray-700 shadow-xl p-2 z-50">
                  <Link to="/leagues" onClick={closeDropdowns} className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <Trophy className="w-4 h-4 text-purple-400" />
                    <div>
                      <div className="font-semibold">Explore Leagues</div>
                      <div className="text-xs text-gray-400">Skill quests & XP</div>
                    </div>
                  </Link>
                  <Link to="/arena" onClick={closeDropdowns} className="block px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <div className="font-semibold">Arena (Coding)</div>
                    <div className="text-xs text-gray-400">Daily interview problems</div>
                  </Link>
                  <Link to="/hackathons" onClick={closeDropdowns} className="block px-3 py-1.5 text-xs text-gray-300 hover:bg-gray-800 rounded-md">Hackathons</Link>
                  <Link to="/awards" onClick={closeDropdowns} className="block px-3 py-1.5 text-xs text-gray-300 hover:bg-gray-800 rounded-md">Annual Awards</Link>
                  <Link to="/startupthon" onClick={closeDropdowns} className="block px-3 py-1.5 text-xs text-gray-300 hover:bg-gray-800 rounded-md">Startupthon</Link>
                </div>
              )}
            </div>

            {/* Jobs & Internships Dropdown */}
            <div className="relative" onMouseLeave={closeDropdowns}>
              <button
                type="button"
                aria-haspopup="true"
                aria-expanded={activeDropdown === 'jobs'}
                onClick={() => setActiveDropdown(activeDropdown === 'jobs' ? null : 'jobs')}
                className="flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-300 hover:text-white rounded-md hover:bg-gray-800/30 transition-colors"
              >
                <span>Jobs</span>
                <ChevronDown className="w-4 h-4 text-gray-400" />
              </button>
              {activeDropdown === 'jobs' && (
                <div className="absolute top-full left-0 mt-1 w-60 rounded-xl bg-[#1f2937] border border-gray-700 shadow-xl p-2 z-50">
                  <Link to="/intern-with-uptoskills" onClick={closeDropdowns} className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <Briefcase className="w-4 h-4 text-orange-400" />
                    <div>
                      <div className="font-semibold">Intern With Us</div>
                      <div className="text-xs text-gray-400">Live cohort opportunities</div>
                    </div>
                  </Link>
                  <Link to="/homejobs" onClick={closeDropdowns} className="block px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <div className="font-semibold">Browse All Jobs</div>
                    <div className="text-xs text-gray-400">Freshers & apprentice roles</div>
                  </Link>
                  <Link to="/jobflow" onClick={closeDropdowns} className="block px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <div className="font-semibold">JobFlow Process</div>
                    <div className="text-xs text-gray-400">Hiring step-by-step</div>
                  </Link>
                  <Link to="/job-fairs" onClick={closeDropdowns} className="block px-3 py-1.5 text-xs text-gray-300 hover:bg-gray-800 rounded-md">Job Fairs & Drives</Link>
                </div>
              )}
            </div>

            {/* Compete Dropdown */}
            <div className="relative" onMouseLeave={closeDropdowns}>
              <button
                type="button"
                aria-haspopup="true"
                aria-expanded={activeDropdown === 'compete'}
                onClick={() => setActiveDropdown(activeDropdown === 'compete' ? null : 'compete')}
                className="flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-300 hover:text-white rounded-md hover:bg-gray-800/30 transition-colors"
              >
                <span>Compete</span>
                <ChevronDown className="w-4 h-4 text-gray-400" />
              </button>
              {activeDropdown === 'compete' && (
                <div className="absolute top-full left-0 mt-1 w-56 rounded-xl bg-[#1f2937] border border-gray-700 shadow-xl p-2 z-50">
                  <Link to="/events" onClick={closeDropdowns} className="block px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <div className="font-semibold">All Competitions</div>
                    <div className="text-xs text-gray-400">Hackathons & CTFs</div>
                  </Link>
                  <Link to="/dashboard" onClick={closeDropdowns} className="block px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <div className="font-semibold">Registered Events</div>
                    <div className="text-xs text-gray-400">Track registrations</div>
                  </Link>
                </div>
              )}
            </div>

            {/* Discover Dropdown */}
            <div className="relative" onMouseLeave={closeDropdowns}>
              <button
                type="button"
                aria-haspopup="true"
                aria-expanded={activeDropdown === 'discover'}
                onClick={() => setActiveDropdown(activeDropdown === 'discover' ? null : 'discover')}
                className="flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-300 hover:text-white rounded-md hover:bg-gray-800/30 transition-colors"
              >
                <span>Discover</span>
                <ChevronDown className="w-4 h-4 text-gray-400" />
              </button>
              {activeDropdown === 'discover' && (
                <div className="absolute top-full left-0 mt-1 w-60 rounded-xl bg-[#1f2937] border border-gray-700 shadow-xl p-2 z-50">
                  <Link to="/blog" onClick={closeDropdowns} className="block px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <div className="font-semibold">Articles & Blogs</div>
                    <div className="text-xs text-gray-400">Industry career guides</div>
                  </Link>
                  <Link to="/ai-interview" onClick={closeDropdowns} className="block px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <div className="font-semibold">AI Interview</div>
                    <div className="text-xs text-gray-400">Real-time mock interviews</div>
                  </Link>
                  <Link to="/ai-resume-builder" onClick={closeDropdowns} className="block px-3 py-2 rounded-lg text-sm text-gray-200 hover:bg-gray-800">
                    <div className="font-semibold">AI Resume Builder</div>
                    <div className="text-xs text-gray-400">ATS formatting tool</div>
                  </Link>
                </div>
              )}
            </div>
          </nav>
        )}

        {/* Right Action Controls */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* If Logged In: Controls from Screenshot 2 & 4 */}
          {user ? (
            <>
              {/* Coins Counter */}
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 font-bold text-xs">
                <Coins className="w-3.5 h-3.5 text-amber-400" />
                <span>{user.coins ?? 0}</span>
              </div>

              {/* Theme Toggle Button */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              >
                {theme === 'dark' ? <Moon className="w-4 h-4 text-blue-400" /> : <Sun className="w-4 h-4 text-amber-400" />}
              </button>

              {/* Notification Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen(prev => !prev);
                    setUserDropdownOpen(false);
                  }}
                  aria-label="View notifications"
                  aria-expanded={notificationsOpen}
                  className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors relative"
                  title="Notifications"
                >
                  <Bell className="w-4 h-4" />
                </button>
                {notificationsOpen && (
                  <div className="absolute right-0 top-full mt-2 w-64 rounded-xl bg-[#1f2937] border border-gray-700 shadow-2xl p-3.5 z-50">
                    <div className="text-xs font-bold text-white">Notifications</div>
                    <p className="mt-1.5 text-[11px] text-gray-400">No new notifications right now.</p>
                    <Link
                      to={user.role === 'intern' || user.role === 'admin' ? '/interns-os/notifications' : '/dashboard'}
                      onClick={closeDropdowns}
                      className="mt-2.5 inline-block text-[11px] font-semibold text-blue-400 hover:underline"
                    >
                      {user.role === 'intern' || user.role === 'admin' ? 'Open notification center' : 'Go to dashboard'}
                    </Link>
                  </div>
                )}
              </div>

              {/* Chat Icon */}
              <Link
                to={user.role === 'intern' ? '/interns-os/assistant' : '/assistant'}
                className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
                title={user.role === 'intern' ? 'Interns OS AI Assistant' : 'UpToSkills AI Assistant'}
                aria-label={user.role === 'intern' ? 'Open Interns OS AI Assistant' : 'Open UpToSkills AI Assistant'}
              >
                <MessageSquare className="w-4 h-4" />
              </Link>

              {/* Profile Avatar Dropdown */}
              <div className="relative" onMouseLeave={() => setUserDropdownOpen(false)}>
                <button
                  type="button"
                  onClick={() => {
                    setUserDropdownOpen(!userDropdownOpen);
                    setNotificationsOpen(false);
                  }}
                  aria-label="Open account menu"
                  aria-expanded={userDropdownOpen}
                  className="flex items-center gap-1.5 p-1 rounded-full hover:ring-2 hover:ring-blue-500 transition-all"
                >
                  {user.avatar ? (
                    <img src={user.avatar} alt={user.name} width={32} height={32} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="w-8 h-8 rounded-full border border-blue-500 object-cover" />
                  ) : (
                    <span className="w-8 h-8 rounded-full border border-blue-500 bg-gradient-to-br from-blue-600 to-teal-500 flex items-center justify-center text-white text-xs font-bold">
                      {user.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </button>
                {userDropdownOpen && (
                  <div className="absolute right-0 top-full mt-2 w-56 rounded-xl bg-[#1f2937] border border-gray-700 shadow-2xl p-2 z-50">
                    <div className="px-3 py-2 border-b border-gray-700/80">
                      <div className="text-xs font-bold text-white truncate">{user.name}</div>
                      <div className="text-[10px] text-gray-400 truncate">{user.email}</div>
                    </div>
                    <div className="mt-1 space-y-0.5 text-xs">
                      <Link
                        to="/dashboard"
                        onClick={closeDropdowns}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-gray-200 hover:bg-gray-800 hover:text-white"
                      >
                        <User className="w-3.5 h-3.5 text-blue-400" />
                        <span>My Dashboard</span>
                      </Link>
                      <Link
                        to="/interns-os/dashboard"
                        onClick={closeDropdowns}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-gray-200 hover:bg-gray-800 hover:text-white"
                      >
                        <GraduationCap className="w-3.5 h-3.5 text-orange-400" />
                        <span>Interns OS Portal</span>
                      </Link>
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-red-400 hover:bg-red-950/30 hover:text-red-300 text-left"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Log out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* If Guest: Controls */
            <>
              <button
                type="button"
                onClick={() => navigate('/homejobs')}
                aria-label="Search opportunities"
                className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
                title="Search Opportunities"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              >
                {theme === 'dark' ? <Moon className="w-4 h-4 text-blue-400" aria-hidden="true" /> : <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />}
              </button>

              <Link
                to="/login"
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Login</span>
              </Link>
            </>
          )}

          {/* For Enterprise Button (Present in ALL Screenshots 1, 2, 3) */}
          <Link
            to="/forcorporate"
            className="hidden sm:inline-flex px-4 py-1.5 rounded-full bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold shadow-md shadow-orange-600/30 transition-colors whitespace-nowrap"
          >
            For Enterprise
          </Link>

          {/* Mobile Hamburger Toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-expanded={mobileMenuOpen}
            className="lg:hidden p-2 rounded-lg text-gray-300 hover:bg-gray-800 hover:text-white transition-colors"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-x-0 top-[65px] bottom-0 bg-[#111827] border-t border-gray-800 overflow-y-auto p-4 z-40">
          <div className="flex flex-col gap-2 pb-8">
            <Link
              to="/"
              onClick={() => setMobileMenuOpen(false)}
              className="px-4 py-3 rounded-xl bg-gray-800/40 text-white font-semibold text-base"
            >
              Home
            </Link>

            <Link
              to="/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              className="px-4 py-3 rounded-xl bg-blue-950/40 border border-blue-800 text-blue-300 font-semibold text-base flex items-center justify-between"
            >
              <span>User Dashboard</span>
              <span className="text-xs bg-blue-600 text-white px-2 py-0.5 rounded-full">New</span>
            </Link>

            <div className="p-3 bg-gray-900/60 rounded-xl border border-gray-800/80">
              <div className="text-xs uppercase tracking-wider text-orange-400 font-bold mb-2">Our Products</div>
              <div className="flex flex-col gap-1 pl-2">
                <Link to="/ai-interview" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">AI Interview</Link>
                <Link to="/ai-assessment" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">AI Assessment</Link>
                <Link to="/ai-resume-builder" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">AI Resume Builder</Link>
                <Link to="/forcollege" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">For Colleges</Link>
                <Link to="/forcorporate" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">For Corporate</Link>
              </div>
            </div>

            <div className="p-3 bg-gray-900/60 rounded-xl border border-gray-800/80">
              <div className="text-xs uppercase tracking-wider text-blue-400 font-bold mb-2">Jobs & Opportunities</div>
              <div className="flex flex-col gap-1 pl-2">
                <Link to="/intern-with-uptoskills" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">Intern With UptoSkills</Link>
                <Link to="/homejobs" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">Browse All Jobs</Link>
                <Link to="/jobflow" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">JobFlow Process</Link>
              </div>
            </div>

            <div className="p-3 bg-gray-900/60 rounded-xl border border-gray-800/80">
              <div className="text-xs uppercase tracking-wider text-purple-400 font-bold mb-2">Compete & Learn</div>
              <div className="flex flex-col gap-1 pl-2">
                <Link to="/leagues" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">Skill Leagues</Link>
                <Link to="/arena" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">Coding Arena</Link>
                <Link to="/hackathons" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">Hackathons</Link>
                <Link to="/startupthon" onClick={() => setMobileMenuOpen(false)} className="py-2 text-sm text-gray-300 hover:text-white">Startupthon</Link>
              </div>
            </div>

            <Link to="/blog" onClick={() => setMobileMenuOpen(false)} className="px-4 py-3 rounded-xl bg-gray-800/40 text-gray-200 font-semibold text-base">
              Articles & Blogs
            </Link>
            <Link to="/support" onClick={() => setMobileMenuOpen(false)} className="px-4 py-3 rounded-xl bg-gray-800/40 text-gray-200 font-semibold text-base">
              Help & Support
            </Link>
            <Link to="/interns-os/dashboard" onClick={() => setMobileMenuOpen(false)} className="px-4 py-3 rounded-xl bg-blue-950/80 border border-blue-700/60 text-blue-300 font-semibold text-base flex items-center justify-between">
              <span>Go to Interns OS</span>
              <span className="text-xs bg-blue-600 text-white px-2 py-0.5 rounded-full">Dashboard</span>
            </Link>
          </div>
        </div>
      )}
    </header>
  );
};
