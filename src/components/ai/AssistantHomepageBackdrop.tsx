import React from 'react';
import {
  ArrowRight,
  Briefcase,
  Calendar,
  ChevronDown,
  ChevronLeft,
  Compass,
  GraduationCap,
  Headphones,
  Home,
  LogIn,
  Moon,
  Rocket,
  Search,
  Sparkles,
  Sun,
  Trophy,
  Users
} from 'lucide-react';
import { BrandLogo } from '../common/BrandLogo';

const RAIL_ITEMS = [
  { label: 'Home', icon: Home, active: true },
  { label: 'Leagues', icon: Trophy },
  { label: 'Jobs', icon: Briefcase },
  { label: 'Compete', icon: Calendar },
  { label: 'Discover', icon: Compass },
  { label: 'Products', icon: Rocket },
  { label: 'Support', icon: Headphones }
];

/**
 * Non-interactive live visual backdrop of the UpToSkills homepage rendered behind
 * the fullscreen AI Assistant so the platform branding, hero, and Pro showcase
 * remain recognizable without altering the actual HomePage or adding focus targets.
 */
export const AssistantHomepageBackdrop: React.FC = () => (
  <div className="assistant-homepage-backdrop" aria-hidden="true">
    {/* Full-bleed atmospheric glows matching the UpToSkills dark canvas */}
    <div className="assistant-homepage-glow assistant-homepage-glow-blue" />
    <div className="assistant-homepage-glow assistant-homepage-glow-orange" />
    <div className="assistant-homepage-glow assistant-homepage-glow-cyan" />

    <div className="assistant-homepage-stage">
      {/* Top Homepage Chrome */}
      <div className="assistant-homepage-header site-chrome border-b border-gray-800/80 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto h-full flex items-center justify-between gap-3">
          <div className="flex items-center shrink-0">
            <BrandLogo className="w-[104px] sm:w-[132px]" priority />
          </div>

          <div className="hidden lg:flex items-center gap-5 text-xs xl:text-sm font-medium text-gray-300">
            {['Leagues', 'Jobs', 'Compete', 'Discover'].map(label => (
              <span key={label} className="inline-flex items-center gap-1 whitespace-nowrap">
                <span>{label}</span>
                <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
              </span>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex p-1.5 rounded-lg text-gray-300">
              <Search className="w-4 h-4" />
            </span>
            <span className="hidden sm:inline-flex p-1.5 rounded-lg text-blue-400 assistant-homepage-theme-icon">
              <Moon className="w-4 h-4 assistant-homepage-moon" />
              <Sun className="w-4 h-4 text-amber-500 assistant-homepage-sun" />
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-600 text-white text-[11px] font-bold shadow-md">
              <LogIn className="w-3 h-3" />
              <span>Login</span>
            </span>
            <span className="hidden sm:inline-flex px-3 py-1 rounded-full bg-orange-600 text-white text-[11px] font-bold shadow-md shadow-orange-600/30 whitespace-nowrap">
              For Enterprise
            </span>
          </div>
        </div>
      </div>

      {/* Main Body: Left Vertical Navigation Rail + Hero + UpToSkills Pro */}
      <div className="assistant-homepage-body">
        <div className="workspace-rail hidden md:flex flex-col items-center py-2.5 w-20 shrink-0 border-r border-gray-800/80 bg-[#0c121e]">
          <span className="p-1 rounded-lg text-gray-500 mb-2">
            <ChevronLeft className="w-4 h-4" />
          </span>
          <div className="flex flex-col gap-1.5 w-full px-1.5">
            {RAIL_ITEMS.map(item => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className={`flex flex-col items-center justify-center p-1.5 rounded-xl ${
                    item.active
                      ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                      : 'text-gray-400'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5" />
                  <span className="text-[10px] font-medium leading-tight text-center">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="assistant-homepage-main">
          {/* Hero Section */}
          <div className="assistant-homepage-hero px-4 sm:px-6 lg:px-8 py-4 lg:py-6">
            <div className="max-w-6xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-center">
              {/* Hero Left Copy */}
              <div className="lg:col-span-7 space-y-3 sm:space-y-4 text-left">
                <div className="inline-flex items-center gap-2 text-xs font-bold text-gray-300">
                  <span>Transform Your</span>
                  <span className="text-cyan-400 font-extrabold tracking-wide">Career</span>
                </div>

                <div className="text-3xl sm:text-4xl xl:text-[3.1rem] font-black tracking-tight text-white leading-[1.06]">
                  <span className="text-orange-500">Let&apos;s Make</span>
                  <br />
                  <span className="bg-gradient-to-r from-blue-400 via-cyan-300 to-teal-300 bg-clip-text text-transparent">
                    Freshers
                  </span>{' '}
                  <span className="bg-gradient-to-r from-blue-500 to-indigo-400 bg-clip-text text-transparent">
                    Employable!
                  </span>
                </div>

                <p className="text-xs sm:text-sm xl:text-base text-gray-300 max-w-lg leading-relaxed">
                  Connecting Colleges, Candidates, and Corporates through an Innovative Tech Platform
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <span className="inline-flex items-center justify-center rounded-full bg-blue-600 text-white px-5 py-2 text-xs sm:text-sm font-bold shadow-lg shadow-blue-900/40">
                    Start My Journey
                  </span>
                  <span className="assistant-hero-cta-outline inline-flex items-center justify-center rounded-full border border-teal-400/50 text-teal-300 px-5 py-2 text-xs sm:text-sm font-bold">
                    <Users className="w-3.5 h-3.5 mr-2" />
                    Contact Us
                  </span>
                </div>

                <div className="hidden sm:flex items-center gap-2 pt-2 text-[11px] text-gray-400 font-medium">
                  <div className="w-3.5 h-6 rounded-full border border-gray-600 flex items-start justify-center p-0.5">
                    <div className="w-1 h-1.5 rounded-full bg-gray-400" />
                  </div>
                  <span>Scroll to explore</span>
                </div>
              </div>

              {/* Hero Right Collage */}
              <div className="hidden lg:flex lg:col-span-5 justify-center">
                <div className="w-full max-w-[430px] space-y-2.5">
                  <div className="assistant-hero-card-codefest rounded-2xl bg-gradient-to-b from-gray-800/95 to-gray-950/95 p-2.5 shadow-2xl border border-gray-700/80">
                    <div className="assistant-hero-card-codefest-inner rounded-xl bg-[#090d16] p-2.5 text-left">
                      <div className="flex items-center justify-between border-b border-gray-800 pb-1.5 mb-2">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-red-500" />
                          <span className="w-2 h-2 rounded-full bg-amber-500" />
                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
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

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="assistant-hero-card-hacks p-2.5 rounded-2xl bg-gradient-to-br from-purple-900/90 via-indigo-900/90 to-black border border-purple-500/40 shadow-xl text-left">
                      <div className="text-[9px] text-purple-300 font-extrabold uppercase tracking-wider mb-0.5">UPTOHACKS 2026</div>
                      <div className="text-xs font-bold text-white leading-tight mb-1.5">All Night Hackathon</div>
                      <span className="inline-block px-2 py-0.5 rounded text-[9px] font-bold bg-amber-500 text-gray-950">
                        Register Now
                      </span>
                    </div>

                    <div className="assistant-hero-card-jobs p-2.5 rounded-2xl bg-gray-900/95 border border-gray-700 shadow-xl text-left">
                      <div className="text-[9px] text-gray-400 font-bold uppercase tracking-wider mb-1 flex items-center justify-between">
                        <span>Jobs For You</span>
                        <Briefcase className="w-3 h-3 text-blue-400" />
                      </div>
                      <div className="space-y-1 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white font-medium truncate">Frontend Developer</span>
                          <span className="text-blue-400 text-[9px] shrink-0">Apply</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white font-medium truncate">React Native Dev</span>
                          <span className="text-blue-400 text-[9px] shrink-0">Apply</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="assistant-hero-card-interview p-2 rounded-2xl bg-[#1f2937]/95 border border-blue-500/40 shadow-xl flex items-center gap-2.5 text-left">
                    <div className="w-7 h-7 rounded-xl bg-blue-600 flex items-center justify-center text-white shrink-0 font-bold text-[11px]">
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
          </div>

          {/* UpToSkills Pro Banner */}
          <div className="assistant-homepage-pro assistant-hero-pro-strip px-4 sm:px-6 lg:px-8 py-3 border-t border-gray-800/80 bg-[#0d131f]/90">
            <div className="max-w-6xl mx-auto">
              <div className="assistant-hero-pro-card flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-purple-950/85 via-indigo-950/70 to-gray-900/90 border border-purple-500/35 shadow-xl">
                <div className="flex items-center gap-3 text-left min-w-0">
                  <div className="assistant-hero-pro-icon w-10 h-10 rounded-xl bg-purple-600/30 border border-purple-400/40 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-5 h-5 text-purple-300" />
                  </div>
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold text-amber-400 uppercase tracking-wider">
                      <Sparkles className="w-3 h-3" />
                      <span>UPTOSKILLS PRO</span>
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-white leading-snug">
                      Your All-in-One AI Career Ecosystem to Upskill, Compete &amp; Get Hired
                    </div>
                  </div>
                </div>
                <span className="hidden sm:inline-flex items-center gap-1.5 shrink-0 rounded-full bg-blue-600 text-white px-4 py-1.5 text-xs font-bold">
                  <span>Explore Pro</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    {/* Balanced scrim so homepage colors & hero stay clear while foreground chat remains legible */}
    <div className="assistant-homepage-scrim" />
  </div>
);
