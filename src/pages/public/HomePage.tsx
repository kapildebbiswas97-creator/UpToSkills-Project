import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  ArrowRight,
  Trophy,
  Briefcase,
  Users,
  GraduationCap,
  Home,
  Compass,
  Rocket,
  Headphones,
  ChevronLeft,
  ChevronRight,
  Calendar
} from 'lucide-react';
import { PublicHeader } from '../../components/public/PublicHeader';
import { PublicFooter } from '../../components/public/PublicFooter';
import { JobCard } from '../../components/public/JobCard';
import { InteractiveMockInterview } from '../../components/public/InteractiveMockInterview';
import { InteractiveAssessment } from '../../components/public/InteractiveAssessment';
import { PublicAIAssistant } from '../../components/ai/PublicAIAssistant';
import { getButtonClasses } from '../../components/common/Button';
import { SAMPLE_JOBS } from '../../data/mockData';
import { useAuthSession } from '../../context/AuthContext';

export const HomePage: React.FC = () => {
  const [jobFilter, setJobFilter] = useState<'All' | 'Job' | 'Internship'>('All');
  const [aiActiveTab, setAiActiveTab] = useState<'interview' | 'assessment'>('interview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const { session } = useAuthSession();
  const isLoggedIn = Boolean(session && session.role !== 'guest');

  const filteredJobs = SAMPLE_JOBS.filter(job => {
    if (jobFilter === 'All') return true;
    return job.type === jobFilter;
  });

  const railItems = [
    { label: 'Home', icon: Home, to: '/', active: true },
    { label: 'Leagues', icon: Trophy, to: '/leagues' },
    { label: 'Jobs', icon: Briefcase, to: '/intern-with-uptoskills' },
    { label: 'Compete', icon: Calendar, to: '/events' },
    { label: 'Discover', icon: Compass, to: '/blog' },
    { label: 'Products', icon: Rocket, to: '/ai-interview' },
    { label: 'Support', icon: Headphones, to: '/support' }
  ];

  return (
    <div className="min-h-screen bg-[#111827] text-gray-100 flex flex-col font-sans">
      <PublicHeader />

      <div className="flex-1 flex pt-[65px]">
        {/* ================= LEFT SLIM RAIL (Matching Screenshot 1 & 3) ================= */}
        <aside
          className={`workspace-rail shrink-0 bg-[#0c121e] border-r border-gray-800/80 transition-all duration-300 hidden md:flex flex-col items-center py-4 z-30 ${
            sidebarCollapsed ? 'w-14' : 'w-20'
          }`}
        >
          {/* Collapse Toggle */}
          <button
            type="button"
            aria-label={sidebarCollapsed ? 'Expand navigation rail' : 'Collapse navigation rail'}
            aria-expanded={!sidebarCollapsed}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-gray-800 mb-4 transition-colors"
            title="Toggle Sidebar"
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>

          {/* Rail Icons */}
          <nav className="flex flex-col gap-3 w-full px-2">
            {railItems.map((item, idx) => {
              const Icon = item.icon;
              return (
                <Link
                  key={idx}
                  to={item.to}
                  className={`flex flex-col items-center justify-center p-2 rounded-xl transition-all group ${
                    item.active
                      ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                      : 'text-gray-400 hover:text-white hover:bg-gray-800/60'
                  }`}
                  title={item.label}
                >
                  <Icon className="w-5 h-5 mb-1 group-hover:scale-110 transition-transform" />
                  {!sidebarCollapsed && (
                    <span className="text-[10px] text-center font-medium leading-tight truncate max-w-full">
                      {item.label}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* ================= MAIN CONTENT AREA ================= */}
        <main id="main-content" tabIndex={-1} className="flex-1 min-w-0">
          {/* ================= HERO SECTION (Matching Screenshot 1 & 3) ================= */}
          <section className="relative overflow-hidden py-12 lg:py-20 border-b border-gray-800/80 px-4 sm:px-6 lg:px-8">
            {/* Background Glows */}
            <div className="ambient-orb absolute -top-20 right-[8%] h-[24rem] w-[34rem] pointer-events-none opacity-70" aria-hidden="true"></div>
            <div className="absolute top-1/4 left-1/3 w-[500px] h-[300px] bg-blue-600/10 blur-[130px] rounded-full pointer-events-none"></div>
            <div className="absolute top-1/3 right-1/4 w-[400px] h-[250px] bg-orange-500/10 blur-[120px] rounded-full pointer-events-none"></div>

            <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center relative z-10">
              {/* Left Column: Headline and CTAs */}
              <div className="lg:col-span-7 space-y-6 text-left">
                {/* Glowing Top Tag */}
                <div className="inline-flex items-center gap-2 text-xs md:text-sm font-bold text-gray-300">
                  <span>Transform Your</span>
                  <span className="text-cyan-400 font-extrabold tracking-wide">Career</span>
                </div>

                {/* Main Headline */}
                <h1 className="text-4xl sm:text-5xl md:text-6xl font-black tracking-tight text-white leading-[1.08]">
                  <span className="text-orange-500">Let's Make</span> <br />
                  <span className="bg-gradient-to-r from-blue-400 via-cyan-300 to-teal-300 bg-clip-text text-transparent">
                    Freshers
                  </span>{' '}
                  <span className="bg-gradient-to-r from-blue-500 to-indigo-400 bg-clip-text text-transparent">
                    Employable!
                  </span>
                </h1>

                {/* Subtitle */}
                <p className="text-base sm:text-lg text-gray-300 max-w-xl leading-relaxed font-normal">
                  Connecting Colleges, Candidates, and Corporates through an Innovative Tech Platform
                </p>

                {/* Hero CTAs */}
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  {isLoggedIn ? (
                    <Link
                      to="/dashboard"
                      className={getButtonClasses({ variant: 'primary-blue', size: 'lg', isPill: true, className: 'px-6 py-3 font-bold shadow-lg shadow-blue-900/40' })}
                    >
                      Visit Dashboard
                    </Link>
                  ) : (
                    <Link to="/register">
                      <span className={getButtonClasses({ variant: 'primary-blue', size: 'lg', isPill: true, className: 'px-6 py-3 font-bold shadow-lg shadow-blue-900/40' })}>
                        Start My Journey
                      </span>
                    </Link>
                  )}

                  <Link
                    to="/support"
                    className={getButtonClasses({ variant: 'outline-teal', size: 'lg', isPill: true, className: 'px-6 py-3 font-bold' })}
                  >
                    <Users className="w-4 h-4 mr-2" />
                    Contact Us
                  </Link>
                </div>

                {/* Scroll Indicator */}
                <div className="pt-8 flex items-center gap-2 text-xs text-gray-500 font-medium">
                  <div className="w-4 h-7 rounded-full border border-gray-600 flex items-start justify-center p-1">
                    <div className="w-1 h-2 rounded-full bg-gray-400 animate-bounce"></div>
                  </div>
                  <span>Scroll to explore</span>
                </div>
              </div>

              {/* Right Column: Hero Collage Visual */}
              <div className="lg:col-span-5 relative flex justify-center pt-4 pb-4 sm:px-2">
                <div className="relative w-full max-w-[460px] space-y-3">
                  {/* Laptop Mockup */}
                  <div className="rounded-2xl bg-gradient-to-b from-gray-800 to-gray-950 p-3 shadow-2xl border border-gray-700/80">
                    <div className="rounded-xl bg-[#090d16] p-3 text-left">
                      <div className="flex items-center justify-between border-b border-gray-800 pb-2 mb-2">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-red-500"></span>
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                        </div>
                        <span className="text-[10px] text-gray-400 font-mono">CODEFEST 2026</span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <div className="p-2 rounded bg-gray-900 border border-gray-800">
                          <span className="text-gray-400 block">Registered</span>
                          <strong className="text-cyan-400 font-mono">1,420 Devs</strong>
                        </div>
                        <div className="p-2 rounded bg-gray-900 border border-gray-800">
                          <span className="text-gray-400 block">Prize Pool</span>
                          <strong className="text-amber-400 font-mono">₹1,50,000</strong>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Highlight Cards Row — Non-overlapping responsive layout */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-2xl bg-gradient-to-br from-purple-900/90 via-indigo-900/90 to-black border border-purple-500/40 shadow-xl text-left">
                      <div className="text-[10px] text-purple-300 font-extrabold uppercase tracking-wider mb-0.5">UPTOHACKS 2026</div>
                      <div className="text-xs font-bold text-white leading-tight mb-2">All Night Hackathon</div>
                      <span className="inline-block px-2 py-0.5 rounded text-[9px] font-bold bg-amber-500 text-gray-950">
                        Register Now
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-gray-900/95 border border-gray-700 shadow-xl text-left">
                      <div className="text-[10px] text-gray-400 font-bold uppercase tracking-wider mb-1.5 flex items-center justify-between">
                        <span>Jobs For You</span>
                        <Briefcase className="w-3 h-3 text-blue-400" aria-hidden="true" />
                      </div>
                      <div className="space-y-1 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white font-medium truncate">Frontend Developer</span>
                          <span className="text-blue-400 text-[10px] shrink-0">Apply</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white font-medium truncate">React Native Dev</span>
                          <span className="text-blue-400 text-[10px] shrink-0">Apply</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* AI Interview & Assessment Banner Card */}
                  <div className="p-2.5 rounded-2xl bg-[#1f2937]/95 border border-blue-500/40 shadow-xl flex items-center gap-3 text-left">
                    <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shrink-0 font-bold text-xs">
                      AI
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">AI Mock Interview</div>
                      <div className="text-[10px] text-gray-400">Real-time Rubric Practice</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* ================= UPTOSKILLS PRO BANNER (Matching Screenshot 1 & 3) ================= */}
          <section className="py-6 px-4 sm:px-6 lg:px-8 border-b border-gray-800 bg-[#0d131f]">
            <div className="max-w-7xl mx-auto">
              <div className="flex flex-col md:flex-row items-center justify-between gap-4 p-5 rounded-2xl bg-gradient-to-r from-purple-950/80 via-indigo-950/60 to-gray-900 border border-purple-500/30 shadow-xl">
                <div className="flex items-center gap-3 text-left">
                  {/* Mascot Icon */}
                  <div className="w-12 h-12 rounded-2xl bg-purple-600/30 border border-purple-400/40 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-6 h-6 text-purple-300" />
                  </div>
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-400 uppercase tracking-wider">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>UPTOSKILLS PRO</span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-white">
                      Your All-in-One AI Career Ecosystem to Upskill, Compete & Get Hired
                    </h3>
                  </div>
                </div>

                <Link
                  to="/subscription"
                  className={`shrink-0 ${getButtonClasses({ variant: 'primary-blue', size: 'md', isPill: true, className: 'px-5 py-2.5 font-bold' })}`}
                >
                  <span>Explore Pro</span>
                  <ArrowRight className="w-4 h-4 ml-1.5" />
                </Link>
              </div>
            </div>
          </section>

          {/* ================= JOBS & INTERNSHIPS DISCOVERY ================= */}
          <section className="py-12 px-4 sm:px-6 lg:px-8 border-b border-gray-800">
            <div className="max-w-7xl mx-auto space-y-6">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-white tracking-tight">Explore Top Opportunities</h2>
                  <p className="text-xs sm:text-sm text-gray-400">Curated fresher vacancies and virtual internships</p>
                </div>
                <div className="flex items-center gap-2">
                  {(['All', 'Job', 'Internship'] as const).map(tab => (
                    <button
                      key={tab}
                      onClick={() => setJobFilter(tab)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        jobFilter === tab ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-300 hover:text-white'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredJobs.slice(0, 3).map(job => (
                  <JobCard key={job.id} job={job} />
                ))}
              </div>
            </div>
          </section>

          {/* ================= AI TOOLS DEMO TABS ================= */}
          <section className="py-12 px-4 sm:px-6 lg:px-8 border-b border-gray-800 bg-[#0f172a]/40">
            <div className="max-w-7xl mx-auto space-y-6">
              <div className="text-center max-w-2xl mx-auto space-y-2">
                <span className="text-xs font-extrabold text-blue-400 uppercase tracking-wider">AI Interactive Suite</span>
                <h2 className="text-2xl sm:text-3xl font-bold text-white">Experience Industry Placement Simulators</h2>
                <p className="text-xs sm:text-sm text-gray-400">Practice real questions asked at top Indian corporate placement drives.</p>
              </div>

              <div className="flex justify-center gap-2">
                <button
                  onClick={() => setAiActiveTab('interview')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                    aiActiveTab === 'interview' ? 'bg-blue-600 text-white shadow-lg' : 'bg-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  AI Mock Interview
                </button>
                <button
                  onClick={() => setAiActiveTab('assessment')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                    aiActiveTab === 'assessment' ? 'bg-blue-600 text-white shadow-lg' : 'bg-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  Skill Assessment Quiz
                </button>
              </div>

              <div className="max-w-4xl mx-auto">
                {aiActiveTab === 'interview' ? <InteractiveMockInterview /> : <InteractiveAssessment />}
              </div>
            </div>
          </section>

          {/* ================= PUBLIC FOOTER ================= */}
          <PublicFooter />
        </main>
      </div>

      {/* Floating Public AI Assistant */}
      <PublicAIAssistant />
    </div>
  );
};
