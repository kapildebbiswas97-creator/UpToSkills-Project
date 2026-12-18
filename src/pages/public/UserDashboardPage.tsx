import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Trophy,
  Briefcase,
  Building,
  Bot,
  Terminal,
  Calendar,
  Zap,
  GraduationCap,
  Award,
  Crown,
  Share2,
  Search,
  Moon,
  Sun,
  Bell,
  MessageSquare,
  ExternalLink,
  Coins,
  FileText,
  HelpCircle,
  QrCode,
  LogOut
} from 'lucide-react';
import { db } from '../../services/databaseService';
import { useTheme } from '../../context/ThemeContext';
import { useAuthSession } from '../../context/AuthContext';
import { apiClient } from '../../services/apiClient';
import { SAMPLE_JOBS } from '../../data/mockData';
import { BrandLogo } from '../../components/common/BrandLogo';
import { OfficialResourcesSection } from '../../components/common/OfficialResourcesSection';

export const UserDashboardPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'competitions'>('competitions');
  const [searchQuery, setSearchQuery] = useState('');
  const [eventType, setEventType] = useState('All Types');
  const [eventMode, setEventMode] = useState('All Modes');
  const [registrationRefresh, setRegistrationRefresh] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const { session } = useAuthSession();
  // ProtectedRoute ensures session is not null by the time this renders,
  // but we keep a safe fallback shape for type-safety
  const user = session ?? {
    name: 'User',
    email: '',
    role: 'candidate' as const,
    avatar: undefined
  };

  // Derive dynamic profile stats from the authenticated user
  const userRecord = useMemo(() => session ? db.getUserById(session.userId) : undefined, [session?.userId]);
  const profileProgress = userRecord?.profileProgress ?? session?.profileProgress ?? 0;
  const userCoins = userRecord?.coins ?? session?.coins ?? 0;
  const registeredCompetitions = useMemo(
    () => session ? db.getRegisteredCompetitions(session.userId) : [],
    [session?.userId, registrationRefresh]
  );
  const visibleCompetitions = useMemo(() => registeredCompetitions.filter(competition => {
    const matchesQuery = competition.title.toLowerCase().includes(searchQuery.trim().toLowerCase());
    const matchesType = eventType === 'All Types' || competition.type === eventType;
    const matchesMode = eventMode === 'All Modes' || competition.mode === eventMode.replace(' / In-Person', '');
    return matchesQuery && matchesType && matchesMode;
  }), [registeredCompetitions, searchQuery, eventType, eventMode]);
  const upcomingCompetition = useMemo(
    () => db.getCompetitions().find(competition => Date.parse(competition.date) > Date.now()),
    []
  );
  const featuredJob = SAMPLE_JOBS[0];
  const isIntern = session?.role === 'intern';

  const handleLogout = async () => {
    await apiClient.logout();
    navigate('/', { replace: true });
  };

  const navItems = [
    { id: 'competitions', label: 'My Competitions', icon: Trophy, active: activeTab === 'competitions' },
    { id: 'jobs', label: 'My Jobs', icon: Briefcase, to: '/homejobs' },
    { id: 'internships', label: 'My Internships', icon: Building, to: '/intern-with-uptoskills' },
    { id: 'ai-hub', label: 'UpToSkills AI Assistant', icon: Bot, to: '/assistant' },
    ...(isIntern ? [{ id: 'interns-os', label: 'Interns OS Portal', icon: Building, to: '/interns-os/dashboard' }] : []),
    { id: 'leagues', label: 'My Leagues', icon: Trophy, to: '/leagues' },
    { id: 'arena', label: 'Arena', icon: Terminal, to: '/arena', badge: 'NEW' },
    { id: 'events', label: 'My Events', icon: Calendar, to: '/events' },
    { id: 'aura', label: 'Aura Rewards', icon: Zap, to: '/leagues/pro-rewards' },
    { id: 'academics', label: 'Academics', icon: GraduationCap, to: '/college-services' },
    { id: 'certificate', label: 'My Certificate', icon: Award, to: '/verify' },
    { id: 'awards', label: 'Awards', icon: Award, to: '/awards' },
    { id: 'subscription', label: 'Subscription', icon: Crown, to: '/subscription' },
    { id: 'refer', label: 'Refer & Earn', icon: Share2, to: '/refer-and-earn' }
  ];

  return (
    <div className="min-h-screen bg-[#0d131f] text-gray-100 flex flex-col font-sans">
      {/* ================= TOP NAVIGATION BAR ================= */}
      <header className="h-[65px] bg-[#111827] border-b border-gray-800 px-4 lg:px-8 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-6">
          <Link to="/" className="flex items-center gap-2">
            <BrandLogo className="w-[126px] sm:w-[145px]" priority />
          </Link>

          {/* Desktop Nav Links */}
          <nav className="hidden md:flex items-center gap-1 text-sm text-gray-300 font-medium">
            <Link to="/leagues" className="flex items-center gap-1 px-3 py-1.5 rounded-lg hover:text-white hover:bg-gray-800/60 transition-colors">
              <span>Learn & Earn</span>
            </Link>
            <Link to="/homejobs" className="flex items-center gap-1 px-3 py-1.5 rounded-lg hover:text-white hover:bg-gray-800/60 transition-colors">
              <span>Jobs</span>
            </Link>
            <Link to="/events" className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-blue-400 bg-blue-950/40 border border-blue-800/50">
              <span>Compete</span>
            </Link>
            <Link to="/blog" className="flex items-center gap-1 px-3 py-1.5 rounded-lg hover:text-white hover:bg-gray-800/60 transition-colors">
              <span>Discover</span>
            </Link>
          </nav>
        </div>

        {/* Right user controls */}
        <div className="flex items-center gap-3">
          {/* Search Button */}
          <Link to="/homejobs" className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors" title="Search Opportunities" aria-label="Search opportunities">
            <Search className="w-4 h-4" />
          </Link>

          {/* Coins Widget */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 font-bold text-xs">
            <Coins className="w-3.5 h-3.5 text-amber-400" />
            <span>{userCoins}</span>
          </div>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
            title="Toggle Theme"
          >
            {theme === 'dark' ? <Moon className="w-4 h-4 text-blue-400" /> : <Sun className="w-4 h-4 text-amber-400" />}
          </button>

          {/* Notifications */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowNotifications(prev => !prev)}
              aria-label="View notifications"
              aria-expanded={showNotifications}
              className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors relative"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
            </button>
            {showNotifications && (
              <div className="absolute right-0 top-full mt-2 w-64 rounded-xl bg-[#1f2937] border border-gray-700 shadow-2xl p-3.5 z-50">
                <div className="text-xs font-bold text-white">Notifications</div>
                <p className="mt-1.5 text-[11px] text-gray-400">No new notifications.</p>
                {isIntern && (
                  <Link
                    to="/interns-os/notifications"
                    onClick={() => setShowNotifications(false)}
                    className="mt-2.5 inline-block text-[11px] font-semibold text-blue-400 hover:underline"
                  >
                    Open Interns OS notifications
                  </Link>
                )}
              </div>
            )}
          </div>

          {/* Messages */}
          <Link to="/assistant" className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors" title="Open UpToSkills AI Assistant" aria-label="Open UpToSkills AI Assistant">
            <MessageSquare className="w-4 h-4" />
          </Link>

          {/* Profile Avatar */}
          <div className="flex items-center gap-2 pl-2 border-l border-gray-800">
            {user.avatar ? (
              <img
                src={user.avatar}
                alt={user.name}
                width={32}
                height={32}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full border border-blue-500 object-cover"
              />
            ) : (
              <div className="w-8 h-8 rounded-full border border-blue-500 bg-gradient-to-br from-blue-600 to-teal-500 flex items-center justify-center text-white font-bold text-sm">
                {user.name.charAt(0).toUpperCase()}
              </div>
            )}
            <button onClick={handleLogout} className="p-2 rounded-lg text-gray-400 hover:text-red-300 hover:bg-gray-800" title="Log out" aria-label="Log out">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* ================= 3-COLUMN DASHBOARD LAYOUT ================= */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto">
        {/* ================= COLUMN 1: LEFT SIDEBAR ================= */}
        <aside className="w-64 shrink-0 bg-[#0f172a] border-r border-gray-800 p-4 hidden md:flex flex-col justify-between">
          <div className="space-y-4">
            {/* User Profile Card */}
            <div className="p-3 rounded-2xl bg-gray-900/90 border border-gray-800/80">
              <div className="flex items-center gap-3">
                {user.avatar ? (
                  <img
                    src={user.avatar}
                    alt=""
                    width={40}
                    height={40}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full border border-blue-500/80 object-cover"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full border border-blue-500/80 bg-gradient-to-br from-blue-600 to-teal-500 flex items-center justify-center text-white font-bold text-sm">
                    {user.name.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    <span>{user.name}</span>
                  </div>
                  <div className="text-[10px] text-gray-400 truncate">{user.email}</div>
                </div>
              </div>

              {/* Dynamic Progress bar */}
              <div className="mt-3">
                <div className="flex items-center justify-between text-[10px] font-semibold text-gray-400 mb-1">
                  <span>Profile Completion</span>
                  <span className="text-cyan-400">{profileProgress}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-gray-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400"
                    style={{ width: `${profileProgress}%` }}
                  ></div>
                </div>
              </div>
            </div>

            {/* Navigation Links */}
            <nav className="space-y-1 text-xs font-medium">
              {navItems.map((item, idx) => {
                const Icon = item.icon;
                if (item.id === 'competitions') {
                  return (
                    <button
                      key={idx}
                      onClick={() => setActiveTab('competitions')}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-bold shadow-md shadow-blue-900/30"
                    >
                      <div className="flex items-center gap-3">
                        <Icon className="w-4 h-4 text-white" />
                        <span>{item.label}</span>
                      </div>
                    </button>
                  );
                }

                return (
                  <Link
                    key={idx}
                    to={item.to || '#'}
                    className="w-full flex items-center justify-between px-3.5 py-2 rounded-xl text-gray-300 hover:text-white hover:bg-gray-800/50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="w-4 h-4 text-gray-400" />
                      <span>{item.label}</span>
                    </div>
                    {item.badge && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Quick link to Interns OS */}
          <div className="pt-4 border-t border-gray-800/80">
            <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider px-3 mb-2">Assistant portals</div>
            <Link
              to="/assistant"
              className="flex items-center gap-2 px-3.5 py-2.5 mb-2 rounded-xl bg-blue-950/50 border border-blue-500/30 text-blue-300 text-xs font-bold hover:bg-blue-900/50 transition-colors"
            >
              <Bot className="w-4 h-4" />
              UpToSkills AI Assistant
            </Link>
            {isIntern && (
              <Link
                to="/interns-os/assistant"
                className="flex items-center gap-2 px-3.5 py-2.5 mb-2 rounded-xl bg-orange-950/40 border border-orange-500/30 text-orange-300 text-xs font-bold hover:bg-orange-900/40 transition-colors"
              >
                <Bot className="w-4 h-4" />
                Interns OS AI Assistant
              </Link>
            )}
            <Link
              to="/interns-os/dashboard"
              className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-orange-950/40 border border-orange-500/30 text-orange-400 text-xs font-bold hover:bg-orange-900/40 transition-colors"
            >
              <span>Switch to Interns OS</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </aside>

        {/* ================= COLUMN 2: CENTER MAIN CONTENT ================= */}
        <main id="main-content" tabIndex={-1} className="flex-1 p-4 lg:p-8 overflow-y-auto">
          <section aria-labelledby="assistant-portals-heading" className="mb-6 rounded-2xl border border-gray-800 bg-gray-900/70 p-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 id="assistant-portals-heading" className="text-sm font-bold text-white">AI assistant portals</h2>
                <p className="text-xs text-gray-400 mt-1">Choose the guide for your task.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link to="/assistant" className="inline-flex items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-950/50 px-3 py-2 text-xs font-semibold text-blue-200 hover:bg-blue-900/60">
                  <Bot className="w-4 h-4" /> UpToSkills AI Assistant
                </Link>
                {isIntern && (
                  <Link to="/interns-os/assistant" className="inline-flex items-center gap-2 rounded-xl border border-orange-500/30 bg-orange-950/40 px-3 py-2 text-xs font-semibold text-orange-200 hover:bg-orange-900/50">
                    <Bot className="w-4 h-4" /> Interns OS AI Assistant
                  </Link>
                )}
              </div>
            </div>
          </section>

          {/* Header Row */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Registered Competitions
            </h1>

            <div className="flex items-center gap-4 w-full sm:w-auto">
              {/* Event search */}
              <div className="relative flex-1 sm:w-64">
                <input
                  type="text"
                  placeholder="Search by event title..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-gray-900 border border-gray-800 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                />
                <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              </div>

              {/* Guide Link */}
              <Link to="/help/guides" className="text-xs text-blue-400 hover:underline flex items-center gap-1 shrink-0">
                <span>How to join hackathons?</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>

          {/* Filters Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8 max-w-xl">
            <div>
              <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider block mb-1.5">
                Event Type
              </label>
              <select
                value={eventType}
                onChange={e => setEventType(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-gray-900 border border-gray-800 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
              >
                <option value="All Types">All Types</option>
                <option value="Hackathon">Hackathon</option>
                <option value="CTF">CTF Challenge</option>
                <option value="Coding">Algorithm Coding</option>
                <option value="Design">Design</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider block mb-1.5">
                Event Mode
              </label>
              <select
                value={eventMode}
                onChange={e => setEventMode(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-gray-900 border border-gray-800 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
              >
                <option>All Modes</option>
                <option>Online</option>
                <option>Offline / In-Person</option>
                <option>Hybrid</option>
              </select>
            </div>
          </div>

          {visibleCompetitions.length > 0 ? (
            <div className="grid gap-3">
              {visibleCompetitions.map(competition => (
                <article key={competition.id} className="p-4 rounded-xl bg-gray-900 border border-gray-800 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-white">{competition.title}</h3>
                    <p className="text-xs text-gray-400 mt-1">{competition.type} · {competition.mode} · {competition.date}</p>
                  </div>
                  <button
                    onClick={() => {
                      apiClient.toggleCompetition(competition.id);
                      setRegistrationRefresh(value => value + 1);
                    }}
                    className="px-3 py-2 rounded-lg border border-gray-700 text-xs text-gray-300 hover:bg-gray-800"
                  >
                    Cancel registration
                  </button>
                </article>
              ))}
            </div>
          ) : (
          /* Empty State Illustration (Matching Screenshot 4) */
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            {/* Running Student Illustration SVG */}
            <div className="w-72 h-64 relative mb-4">
              <svg viewBox="0 0 400 350" className="w-full h-full" fill="none" xmlns="http://www.w3.org/2000/svg">
                {/* Background cloud elements */}
                <ellipse cx="200" cy="180" rx="160" ry="110" fill="#1e293b" fillOpacity="0.5" />
                <circle cx="90" cy="90" r="18" fill="#3b82f6" fillOpacity="0.2" />
                <circle cx="310" cy="80" r="14" fill="#f97316" fillOpacity="0.2" />

                {/* Floating objects: Trophy */}
                <rect x="290" y="90" width="30" height="34" rx="4" fill="#f59e0b" />
                <path d="M285 96 C280 96 280 110 288 112" stroke="#f59e0b" strokeWidth="3" />
                <path d="M325 96 C330 96 330 110 322 112" stroke="#f59e0b" strokeWidth="3" />

                {/* Floating objects: Laptop */}
                <rect x="70" y="115" width="48" height="30" rx="3" fill="#64748b" />
                <rect x="73" y="118" width="42" height="24" rx="2" fill="#0f172a" />
                <path d="M64 145 H124" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" />

                {/* Floating objects: Medal & Calendar */}
                <circle cx="315" cy="175" r="16" fill="#eab308" />
                <rect x="300" y="125" width="28" height="28" rx="4" fill="#38bdf8" fillOpacity="0.8" />

                {/* Character: Running female student */}
                <circle cx="205" cy="115" r="22" fill="#fed7aa" />
                <path d="M190 105 C190 90 225 88 228 105 C232 120 224 135 210 135 Z" fill="#3b82f6" />
                <path d="M195 137 L175 195 L225 195 L215 137 Z" fill="#ffffff" />
                <path d="M185 195 L160 250 L145 285" stroke="#1d4ed8" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M215 195 L245 235 L285 245" stroke="#1d4ed8" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
                {/* Sneakers */}
                <ellipse cx="140" cy="288" rx="14" ry="7" fill="#f97316" />
                <ellipse cx="292" cy="248" rx="14" ry="7" fill="#f97316" />
              </svg>
            </div>

            <h3 className="text-base font-bold text-gray-200 mb-1">
              No events found
            </h3>
            <p className="text-xs text-gray-400 max-w-sm mb-6">
              You have not registered for any upcoming hackathons or coding competitions yet.
            </p>

            <Link
              to="/hackathons"
              className="px-5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-lg shadow-blue-900/40 transition-colors"
            >
              Browse Open Hackathons
            </Link>
          </div>
          )}
          <div className="mt-8">
            <OfficialResourcesSection />
          </div>
        </main>

        {/* ================= COLUMN 3: RIGHT SIDEBAR ================= */}
        <aside className="w-80 shrink-0 bg-[#0f172a] border-l border-gray-800 p-4 hidden xl:flex flex-col gap-6">
          {/* 1. Quick Actions 2x2 Grid (Matching Screenshot 4) */}
          <div>
            <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-3">
              Quick Actions
            </h4>
            <div className="grid grid-cols-2 gap-2.5">
              {/* Refer and Earn */}
              <Link
                to="/leagues/pro-rewards"
                className="p-3 rounded-2xl bg-gradient-to-br from-emerald-600/90 to-teal-700/80 border border-emerald-500/30 text-white flex flex-col justify-between h-24 hover:scale-[1.02] transition-transform shadow-lg"
              >
                <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center">
                  <Coins className="w-4 h-4 text-white" />
                </div>
                <span className="text-xs font-bold leading-tight">Refer and<br />Earn</span>
              </Link>

              {/* Intern at UptoSkills */}
              <Link
                to="/intern-with-uptoskills"
                className="p-3 rounded-2xl bg-gradient-to-br from-blue-600/90 to-indigo-700/80 border border-blue-500/30 text-white flex flex-col justify-between h-24 hover:scale-[1.02] transition-transform shadow-lg"
              >
                <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center">
                  <GraduationCap className="w-4 h-4 text-white" />
                </div>
                <span className="text-xs font-bold leading-tight">Intern at<br />UptoSkills</span>
              </Link>

              {/* Resume Builder */}
              <Link
                to="/ai-resume-builder"
                className="p-3 rounded-2xl bg-gradient-to-br from-sky-500/90 to-blue-600/80 border border-sky-400/30 text-white flex flex-col justify-between h-24 hover:scale-[1.02] transition-transform shadow-lg"
              >
                <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center">
                  <FileText className="w-4 h-4 text-white" />
                </div>
                <span className="text-xs font-bold leading-tight">Resume<br />Builder</span>
              </Link>

              {/* Guides and FAQs */}
              <Link
                to="/help/faqs"
                className="p-3 rounded-2xl bg-gradient-to-br from-purple-600/90 to-pink-600/80 border border-purple-500/30 text-white flex flex-col justify-between h-24 hover:scale-[1.02] transition-transform shadow-lg"
              >
                <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center">
                  <HelpCircle className="w-4 h-4 text-white" />
                </div>
                <span className="text-xs font-bold leading-tight">Guides and<br />FAQ's</span>
              </Link>
            </div>
          </div>

          {/* 2. Public job feed */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                Opportunities
              </h4>
              <Link to="/homejobs" className="text-[11px] text-blue-400 hover:underline">
                View all
              </Link>
            </div>

            <div className="p-3.5 rounded-2xl bg-gray-900 border border-gray-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-950 border border-blue-800 flex items-center justify-center font-bold text-blue-400 text-xs">
                  {featuredJob.company.slice(0, 4).toUpperCase()}
                </div>
                <div>
                  <div className="text-xs font-bold text-white">{featuredJob.company}</div>
                  <div className="text-[11px] text-gray-400">{featuredJob.title}</div>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-blue-600 text-white text-[10px] font-bold">
                Job
              </span>
            </div>
          </div>

          {/* 3. Upcoming public competition */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                Competitions
              </h4>
              <Link to="/hackathons" className="text-[11px] text-blue-400 hover:underline">
                View all
              </Link>
            </div>

            {upcomingCompetition ? (
              <div className="rounded-2xl overflow-hidden border border-purple-500/40 bg-gradient-to-br from-purple-950 via-gray-900 to-black p-3.5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] text-gray-400">{upcomingCompetition.date}</span>
                  <span className="px-2 py-0.5 rounded text-[9px] font-extrabold bg-purple-500/20 text-purple-300 border border-purple-500/40">{upcomingCompetition.type}</span>
                </div>
                <h5 className="text-sm font-extrabold text-white tracking-wider mb-1">{upcomingCompetition.title}</h5>
                <div className="text-[10px] text-gray-400">{upcomingCompetition.mode}</div>
              </div>
            ) : <p className="text-xs text-gray-500">No upcoming competitions.</p>}
          </div>

          {/* 4. Mobile App QR Widget */}
          <div className="p-3.5 rounded-2xl bg-gray-900 border border-gray-800 flex items-center gap-3">
            <div className="p-2 bg-white rounded-xl text-gray-900 shrink-0">
              <QrCode className="w-8 h-8" />
            </div>
            <div className="text-[11px] text-gray-400">
              <strong className="text-white block font-semibold">Scan to download</strong>
              Get UpToSkills app on Android & iOS
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
