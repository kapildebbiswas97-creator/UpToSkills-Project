import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Award,
  Bell,
  BookOpen,
  Bot,
  BriefcaseBusiness,
  CalendarCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CheckSquare,
  FileQuestion,
  Home,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Newspaper,
  Star,
  User,
  Users,
  Video
} from 'lucide-react';
import { BrandLogo } from '../common/BrandLogo';
import { useAuthSession } from '../../context/AuthContext';

interface InternsOSSidebarProps {
  onNavigate?: () => void;
}

export const InternsOSSidebar: React.FC<InternsOSSidebarProps> = ({ onNavigate }) => {
  const [socialOpen, setSocialOpen] = useState(true);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const { session } = useAuthSession();
  const displayName = session?.name ?? 'Intern';
  const navigate = useNavigate();

  const handleLogout = async () => {
    const { apiClient } = await import('../../services/apiClient');
    await apiClient.logout();
    onNavigate?.();
    navigate('/', { replace: true });
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-9 items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium transition-colors ${
      isActive
        ? 'bg-teal-950/60 text-teal-300 border-l-2 border-teal-400'
        : 'text-gray-300 hover:bg-[#171717] hover:text-white'
    }`;

  const item = (to: string, label: string, Icon: React.ComponentType<{ className?: string }>, indent = false) => {
    const content = <><Icon className={`h-4 w-4 shrink-0 ${indent ? 'ml-1' : ''}`} /><span className="truncate">{label}</span></>;
    if (to.includes('#')) {
      return <Link key={to} to={to} className="flex min-h-9 items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium text-gray-300 transition-colors hover:bg-[#171717] hover:text-white" onClick={onNavigate}>{content}</Link>;
    }
    return <NavLink key={to} to={to} className={navLinkClass} onClick={onNavigate}>{content}</NavLink>;
  };

  return (
    <aside className="workspace-rail flex h-full min-h-0 w-[230px] shrink-0 flex-col border-r border-[#292d32] bg-[#080808] text-gray-100">
      <div className="flex h-[80px] shrink-0 items-center border-b border-[#292d32] px-4">
        <Link to="/interns-os/dashboard" onClick={onNavigate} aria-label="Interns OS Dashboard">
          <BrandLogo className="w-[180px]" priority />
        </Link>
      </div>

      <nav aria-label="Interns OS navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-3">
        {item('/interns-os/dashboard', 'Dashboard', LayoutDashboard)}
        {item('/interns-os/tasks', 'Tasks', CheckSquare)}

        <div className="pt-1">
          <button
            type="button"
            onClick={() => setSocialOpen(value => !value)}
            aria-expanded={socialOpen}
            className="flex min-h-9 w-full items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium text-gray-300 hover:bg-[#171717] hover:text-white"
          >
            <MessageSquare className="h-4 w-4 shrink-0" />
            <span className="flex-1 text-left">Social Network</span>
            {socialOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {socialOpen && <div className="mt-1 space-y-0.5 border-l border-[#333] ml-5 pl-1">
            {item('/interns-os/social', 'Feed & Stream', MessageSquare, true)}
            {item('/interns-os/communities', 'Communities', Users, true)}
            {item('/interns-os/knowledge', 'Knowledge & Q&A', BookOpen, true)}
          </div>}
        </div>

        {item('/interns-os/opportunities', 'Opportunities', BriefcaseBusiness)}
        {item('/interns-os/discussions', 'Messages & Discussions', MessageSquare)}
        {item('/interns-os/dashboard#impact', 'My Impact', Star)}

        <div className="pt-1">
          <button
            type="button"
            onClick={() => setPeopleOpen(value => !value)}
            aria-expanded={peopleOpen}
            className="flex min-h-9 w-full items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium text-gray-300 hover:bg-[#171717] hover:text-white"
          >
            <Users className="h-4 w-4 shrink-0" />
            <span className="flex-1 text-left">People</span>
            {peopleOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {peopleOpen && <div className="mt-1 space-y-0.5 border-l border-[#333] ml-5 pl-1">
            {item('/interns-os/team', 'Cohort team', Users, true)}
          </div>}
        </div>

        {item('/interns-os/meetings', 'Meetings', Video)}
        {item('/interns-os/assistant', 'Interns OS AI Assistant', Bot)}

        <div className="px-3 pb-1 pt-3 text-[11px] font-semibold text-gray-400">Personal</div>
        {item('/interns-os/attendance', 'My Attendance', CalendarCheck)}
        {item('/interns-os/ratings', 'My Ratings', Star)}
        {item('/interns-os/requests', 'My Requests', FileQuestion)}
        {item('/interns-os/notices', 'Notice Board', Bell)}
        {item('/interns-os/certificates', 'My Certificates', Award)}
        {item('/interns-os/notifications', 'Notifications', Bell)}
        {item('/interns-os/profile', 'My Profile', User)}
        {item('/interns-os/news', 'News', Newspaper)}
      </nav>

      <div className="shrink-0 border-t border-[#292d32] p-2.5">
        <div className="flex items-center gap-2 rounded-md border border-[#30343a] bg-[#101010] p-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#202020] text-xs font-bold text-teal-300">
            {displayName.trim().charAt(0).toUpperCase() || 'I'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-white">{displayName}</div>
            <div className="text-[10px] text-gray-400">Intern</div>
          </div>
          <button onClick={handleLogout} aria-label="Log out" title="Log out" className="rounded p-2 text-gray-400 hover:bg-[#222] hover:text-red-300">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
        <Link to="/" onClick={onNavigate} className="mt-1.5 flex items-center justify-center gap-2 rounded px-2 py-2 text-xs text-gray-400 hover:bg-[#171717] hover:text-white">
          <Home className="h-3.5 w-3.5" />
          Homepage
          <ChevronLeft className="h-3.5 w-3.5" />
        </Link>
      </div>
    </aside>
  );
};
