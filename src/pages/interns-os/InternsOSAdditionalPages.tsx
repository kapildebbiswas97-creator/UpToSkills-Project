import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Video,
  Calendar,
  Clock,
  ExternalLink,
  PlusCircle,
  AlertCircle,
  CheckCircle2,
  Bell,
  MessageSquare,
  ThumbsUp,
  Share2,
  BookOpen,
  ShieldAlert,
  ArrowLeft,
  Mail,
  KeyRound,
  Lock,
  Eye,
  EyeOff
} from 'lucide-react';
import { Button, getButtonClasses } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { apiClient } from '../../services/apiClient';
import { PasswordStrength } from '../../components/common/PasswordStrength';
import { copyTextToClipboard } from '../../utils/clipboard';

// ==========================================
// 1. IOS-30: Cohort Meetings (/interns-os/meetings)
// ==========================================
export const InternsMeetingsPage: React.FC = () => {
  const meetings = [
    {
      id: 'mtg-01',
      title: 'Daily Frontend & AI Standup',
      time: '10:00 AM - 10:30 AM IST (Mon-Fri)',
      host: 'Priya Sharma (Tech Lead)',
      link: 'https://meet.google.com/upt-standup-2026',
      status: 'Live at 10 AM',
      type: 'Daily',
      agenda: 'Yesterday blockers, today deliverables, PR reviews'
    },
    {
      id: 'mtg-02',
      title: 'Sprint 4 Architecture & RAG Review',
      time: 'Thursday, 4:00 PM - 5:00 PM IST',
      host: 'Arun Varma (Lead AI Architect)',
      link: 'https://meet.google.com/upt-arch-review',
      status: 'Upcoming',
      type: 'Weekly',
      agenda: 'Vector embeddings, chunking strategy, evaluation metrics'
    },
    {
      id: 'mtg-03',
      title: 'Mentor 1:1 Check-in',
      time: 'Friday, 2:30 PM - 3:00 PM IST',
      host: 'Siddharth Roy (Senior Mentor)',
      link: 'https://meet.google.com/upt-mentor-1on1',
      status: 'Scheduled',
      type: 'Bi-Weekly',
      agenda: 'Individual milestone tracking, rating feedback, career advice'
    }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-800">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white">Cohort Syncs & Standups</h2>
          <p className="text-xs md:text-sm text-gray-400">Scheduled video calls, daily check-ins, and mentor 1:1 sessions.</p>
        </div>
        <a
          href="https://meet.google.com/new"
          target="_blank"
          rel="noopener noreferrer"
          className={getButtonClasses({ variant: 'primary-orange', size: 'sm' })}
        >
          <span className="inline-flex shrink-0"><PlusCircle className="w-4 h-4" /></span>
          <span>Start Ad-Hoc Sync</span>
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {meetings.map((m) => (
          <div key={m.id} className="p-5 rounded-2xl bg-[#1f2937] border border-gray-800 space-y-4 hover:border-gray-700 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-950 text-blue-400 border border-blue-800">
                {m.type}
              </span>
              <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                {m.status}
              </span>
            </div>

            <div>
              <h3 className="text-base font-bold text-white">{m.title}</h3>
              <p className="text-xs text-gray-400 mt-1">{m.agenda}</p>
            </div>

            <div className="space-y-1.5 text-xs text-gray-300 pt-2 border-t border-gray-800">
              <div className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-orange-400" />
                <span>{m.time}</span>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-teal-400" />
                <span>Host: {m.host}</span>
              </div>
            </div>

            <a
              href={m.link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 hover:text-orange-300 border border-orange-500/30 text-xs font-bold transition-colors"
            >
              <Video className="w-4 h-4" />
              <span>Join Google Meet</span>
              <ExternalLink className="w-3.5 h-3.5 ml-1" />
            </a>
          </div>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 2. IOS-33: Intern Requests (/interns-os/requests)
// ==========================================
export const InternsRequestsPage: React.FC = () => {
  const [requests, setRequests] = useState([
    {
      id: 'REQ-101',
      category: 'Leave of Absence',
      subject: 'University Semester Final Exam (3 Days)',
      date: '18 Nov 2026',
      status: 'Approved',
      reviewer: 'HR Operations',
      note: 'Granted. Please submit makeup proofs for tasks by Nov 25.'
    },
    {
      id: 'REQ-102',
      category: 'Mentor Pairing',
      subject: 'Request 1:1 on Vector Search Implementation',
      date: '20 Nov 2026',
      status: 'In Review',
      reviewer: 'Tech Lead Priya',
      note: 'Scheduled for Thursday 4:30 PM.'
    },
    {
      id: 'REQ-103',
      category: 'Certificate Reissue',
      subject: 'Name Spelling Correction on Mid-Term Certificate',
      date: '21 Nov 2026',
      status: 'Pending',
      reviewer: 'Records Team',
      note: 'Under verification against government ID.'
    }
  ]);

  const [showModal, setShowModal] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('Leave of Absence');
  const [details, setDetails] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    const newReq = {
      id: `REQ-${Math.floor(100 + Math.random() * 900)}`,
      category,
      subject,
      date: 'Today',
      status: 'Pending',
      reviewer: 'Triage Lead',
      note: details || 'Awaiting mentor review'
    };
    setRequests([newReq, ...requests]);
    setSubject('');
    setDetails('');
    setShowModal(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-800">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white">Requests & Tickets</h2>
          <p className="text-xs md:text-sm text-gray-400">Submit requests for exam leaves, mentor assistance, or certificate updates.</p>
        </div>
        <Button variant="primary-orange" size="sm" onClick={() => setShowModal(true)} leftIcon={<PlusCircle className="w-4 h-4" />}>
          New Request
        </Button>
      </div>

      <div className="space-y-3">
        {requests.map((r) => (
          <div key={r.id} className="p-4 rounded-xl bg-[#1f2937] border border-gray-800 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:border-gray-700 transition-all">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-gray-400">{r.id}</span>
                <span className="text-xs font-semibold text-orange-400 px-2 py-0.5 rounded-md bg-orange-950/60 border border-orange-800/80">
                  {r.category}
                </span>
                <span className="text-xs text-gray-400">• {r.date}</span>
              </div>
              <h4 className="text-sm font-bold text-white">{r.subject}</h4>
              <p className="text-xs text-gray-400">{r.note}</p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className={`text-xs font-bold px-3 py-1 rounded-full border ${
                r.status === 'Approved' ? 'bg-emerald-950/80 text-emerald-400 border-emerald-800' :
                r.status === 'In Review' ? 'bg-blue-950/80 text-blue-400 border-blue-800' :
                'bg-amber-950/80 text-amber-400 border-amber-800'
              }`}>
                {r.status}
              </span>
            </div>
          </div>
        ))}
      </div>

      <Modal isOpen={showModal} onClose={() => setShowModal(false)} title="Create New Request" maxWidth="md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="req-category" className="block text-xs font-bold text-gray-300 mb-1">Category</label>
            <select
              id="req-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-gray-900 border border-gray-700 text-xs text-white outline-none focus:border-orange-500"
            >
              <option>Leave of Absence</option>
              <option>Mentor Pairing</option>
              <option>Certificate Reissue</option>
              <option>Technical Equipment</option>
              <option>General Support</option>
            </select>
          </div>

          <div>
            <label htmlFor="req-subject" className="block text-xs font-bold text-gray-300 mb-1">Subject / Summary</label>
            <input
              id="req-subject"
              type="text"
              required
              placeholder="e.g. Leave request for 24-26 Nov for college exams"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-gray-900 border border-gray-700 text-xs text-white outline-none focus:border-orange-500"
            />
          </div>

          <div>
            <label htmlFor="req-details" className="block text-xs font-bold text-gray-300 mb-1">Details & Supporting Notes</label>
            <textarea
              id="req-details"
              rows={3}
              placeholder="Provide any relevant context for the reviewer..."
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-gray-900 border border-gray-700 text-xs text-white outline-none focus:border-orange-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="dark" size="sm" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary-orange" size="sm">Submit Request</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

// ==========================================
// 3. IOS-38: Notifications (/interns-os/notifications)
// ==========================================
export const InternsNotificationsPage: React.FC = () => {
  const [notifications, setNotifications] = useState([
    {
      id: 1,
      title: 'Task Deliverable #103 Reviewed & Approved',
      time: '2 hours ago',
      category: 'Tasks',
      read: false,
      desc: 'Mentor Siddharth Roy awarded 98/100 points with note: "Clean documentation and test assertions."'
    },
    {
      id: 2,
      title: 'Cohort All-Hands Town Hall Scheduled',
      time: 'Yesterday at 5:00 PM',
      category: 'Announcements',
      read: true,
      desc: 'Join the community sync this Friday at 4:00 PM for program updates and leaderboard recognitions.'
    },
    {
      id: 3,
      title: 'Attendance Streak Milestone: 7 Days Active',
      time: '3 days ago',
      category: 'Attendance',
      read: true,
      desc: 'You have completed all daily check-ins on time this week. Bonus +150 XP credited.'
    },
    {
      id: 4,
      title: 'New AI Problem Set Released in Arena',
      time: '5 days ago',
      category: 'Arena',
      read: true,
      desc: 'Practice 5 new dynamic programming and tree traversal challenges with automated unit test runner.'
    }
  ]);

  const unreadCount = notifications.filter(n => !n.read).length;

  const markAllRead = () => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  };

  const toggleRead = (id: number) => {
    setNotifications(prev => prev.map(n => (n.id === id ? { ...n, read: !n.read } : n)));
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between pb-4 border-b border-gray-800">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white">Notifications Inbox</h2>
          <p className="text-xs md:text-sm text-gray-400">
            Activity updates, review notifications, and announcements{unreadCount > 0 ? ` · ${unreadCount} unread` : ''}.
          </p>
        </div>
        <button
          type="button"
          onClick={markAllRead}
          disabled={unreadCount === 0}
          className="text-xs font-bold text-orange-400 hover:text-orange-300 disabled:opacity-40 disabled:cursor-default"
        >
          {unreadCount === 0 ? 'All Read' : 'Mark All as Read'}
        </button>
      </div>

      <div className="space-y-3">
        {notifications.map((n) => (
          <button
            type="button"
            key={n.id}
            onClick={() => toggleRead(n.id)}
            aria-pressed={!n.read}
            className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${
              !n.read ? 'bg-[#1f2937] border-orange-500/40 shadow-sm' : 'bg-[#1f2937]/60 border-gray-800'
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className={`p-2 rounded-lg mt-0.5 ${!n.read ? 'bg-orange-500/20 text-orange-400' : 'bg-gray-800 text-gray-400'}`}>
                  <Bell className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white">{n.title}</span>
                    {!n.read && <span className="w-2 h-2 rounded-full bg-orange-500" aria-label="Unread" />}
                  </div>
                  <p className="text-xs text-gray-300 mt-1">{n.desc}</p>
                  <span className="text-[10px] text-gray-400 mt-2 block">{n.time} • {n.category}</span>
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 4. IOS-21 & IOS-22: Social Hub (/interns-os/social, /interns-os/social/:tab)
// ==========================================
export const InternsSocialPage: React.FC = () => {
  const { tab = 'all' } = useParams();
  const [activeTab, setActiveTab] = useState(tab);
  const [likedIds, setLikedIds] = useState<number[]>([]);

  const posts = [
    {
      id: 1,
      author: 'Aarav Patel (Backend Track)',
      time: '3 hours ago',
      content: 'Just finished integrating the local SQLite mock database for our module! Tests run in under 400ms now. Happy to share notes if anyone is working on data persistence.',
      likes: 14,
      comments: 5,
      tag: 'tech'
    },
    {
      id: 2,
      author: 'Sneha Kulkarni (AI Track)',
      time: '6 hours ago',
      content: 'Quick tip: When testing the RAG service query responses, remember to mock the stopword weights to prevent flaky similarity scores on short phrases!',
      likes: 22,
      comments: 8,
      tag: 'tech'
    },
    {
      id: 3,
      author: 'Mentor Team',
      time: '1 day ago',
      content: 'Reminder for all interns: Sprint 4 proof submissions close this Sunday 11:59 PM IST. Ensure your GitHub repo links and demo links are publicly accessible.',
      likes: 31,
      comments: 2,
      tag: 'announcements'
    }
  ];

  const filtered = activeTab === 'all' ? posts : posts.filter((p) => p.tag === activeTab);
  const togglePostLike = (id: number) => {
    setLikedIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-gray-800">
        <h2 className="text-xl md:text-2xl font-extrabold text-white">Cohort Social Hub</h2>
        <p className="text-xs md:text-sm text-gray-400">Collaborate with peers, share knowledge, and stay connected.</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-gray-800 pb-2">
        {['all', 'tech', 'announcements'].map((t) => (
          <button
            key={t}
            onClick={() => setActiveTab(t)}
            className={`px-4 py-1.5 rounded-lg text-xs font-bold capitalize transition-colors ${
              activeTab === t
                ? 'bg-orange-500 text-white'
                : 'bg-gray-800 text-gray-400 hover:text-white'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Feed */}
      <div className="space-y-4">
        {filtered.map((post) => (
          <div key={post.id} className="p-5 rounded-2xl bg-[#1f2937] border border-gray-800 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-white">{post.author}</h4>
                <span className="text-[10px] text-gray-400">{post.time}</span>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-800 text-gray-300 uppercase">
                {post.tag}
              </span>
            </div>

            <p className="text-xs md:text-sm text-gray-200 leading-relaxed">{post.content}</p>

            <div className="flex items-center gap-6 pt-3 border-t border-gray-800 text-xs text-gray-400">
              <button
                type="button"
                onClick={() => togglePostLike(post.id)}
                className={`flex items-center gap-1.5 transition-colors ${likedIds.includes(post.id) ? 'text-orange-400 font-semibold' : 'hover:text-orange-400'}`}
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                <span>{post.likes + (likedIds.includes(post.id) ? 1 : 0)}</span>
              </button>
              <Link to="/interns-os/discussions" className="flex items-center gap-1.5 hover:text-blue-400 transition-colors">
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{post.comments} comments</span>
              </Link>
              <button
                type="button"
                onClick={() => { void copyTextToClipboard(window.location.href); }}
                className="flex items-center gap-1.5 hover:text-teal-400 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 5. IOS-09: Knowledge Base (/interns-os/knowledge)
// ==========================================
export const InternsKnowledgePage: React.FC = () => {
  const articles = [
    { title: 'Cohort Getting Started & Dev Setup', category: 'Onboarding', duration: '5 min read' },
    { title: 'Git Branching & Pull Request Checklist', category: 'Engineering', duration: '8 min read' },
    { title: '10-Point Performance Rubric & Evaluation', category: 'Academics', duration: '6 min read' },
    { title: 'Daily Check-in & Leave Request Guidelines', category: 'HR Policy', duration: '4 min read' },
    { title: 'Submitting Task Proofs & Demo Loom Videos', category: 'Deliverables', duration: '7 min read' },
    { title: 'Code Review Guidelines & Style Guide', category: 'Engineering', duration: '10 min read' }
  ];

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-gray-800">
        <h2 className="text-xl md:text-2xl font-extrabold text-white">Intern Knowledge Base</h2>
        <p className="text-xs md:text-sm text-gray-400">Guides, policies, and standard operating procedures for the internship program.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {articles.map((art, idx) => (
          <div key={idx} className="p-4 rounded-xl bg-[#1f2937] border border-gray-800 hover:border-gray-700 transition-all flex items-start gap-3">
            <div className="p-2.5 rounded-lg bg-orange-500/10 text-orange-400 shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-orange-400 uppercase tracking-wider">{art.category}</span>
              <h4 className="text-sm font-bold text-white mt-0.5">{art.title}</h4>
              <span className="text-[11px] text-gray-400 mt-1 block">{art.duration}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 6. IOS-08: Discussions (/interns-os/discussions)
// ==========================================
export const InternsDiscussionsPage: React.FC = () => {
  const [questions, setQuestions] = useState([
    {
      id: 'q-1',
      status: 'Answered',
      author: 'Rohan Sharma',
      time: '4 hours ago',
      title: 'How to structure Vitest unit tests for async custom hooks?',
      body: 'I am testing the usePageTitle hook and need to verify location transitions. What is the recommended setup?',
      reply: 'Wrap the hook execution inside MemoryRouter or standard BrowserRouter inside renderHook, then assert on document.title after each render cycle.'
    }
  ]);
  const [showAsk, setShowAsk] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');

  const handleAsk = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newBody.trim()) return;
    setQuestions(prev => [
      {
        id: `q-${Date.now()}`,
        status: 'Open',
        author: 'You',
        time: 'Just now',
        title: newTitle.trim(),
        body: newBody.trim(),
        reply: ''
      },
      ...prev
    ]);
    setNewTitle('');
    setNewBody('');
    setShowAsk(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between pb-4 border-b border-gray-800">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white">Technical Discussions</h2>
          <p className="text-xs md:text-sm text-gray-400">Ask questions, troubleshoot code, and exchange peer solutions.</p>
        </div>
        <Button variant="primary-orange" size="sm" onClick={() => setShowAsk(prev => !prev)} leftIcon={<PlusCircle className="w-4 h-4" />}>
          {showAsk ? 'Close Form' : 'Ask Question'}
        </Button>
      </div>

      {showAsk && (
        <form onSubmit={handleAsk} className="p-5 rounded-2xl bg-[#1f2937] border border-orange-500/40 space-y-3">
          <div>
            <label htmlFor="discussion-title" className="block text-xs font-bold text-gray-300 mb-1">Question Title</label>
            <input
              id="discussion-title"
              type="text"
              required
              placeholder="e.g. How to configure CORS for local API proxy?"
              value={newTitle}
              onChange={e => setNewTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-gray-900 border border-gray-700 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label htmlFor="discussion-body" className="block text-xs font-bold text-gray-300 mb-1">Details</label>
            <textarea
              id="discussion-body"
              rows={3}
              required
              placeholder="Describe what you tried and what error you encountered..."
              value={newBody}
              onChange={e => setNewBody(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-gray-900 border border-gray-700 text-xs text-white outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="dark" size="sm" onClick={() => setShowAsk(false)}>Cancel</Button>
            <Button type="submit" variant="primary-orange" size="sm">Post Question</Button>
          </div>
        </form>
      )}

      <div className="space-y-4">
        {questions.map(q => (
          <div key={q.id} className="p-5 rounded-2xl bg-[#1f2937] border border-gray-800 space-y-3">
            <div className="flex items-center gap-2">
              <span className={`text-xs font-bold px-2 py-0.5 rounded border ${q.status === 'Answered' ? 'text-emerald-400 bg-emerald-950 border-emerald-800' : 'text-amber-400 bg-amber-950 border-amber-800'}`}>
                {q.status}
              </span>
              <span className="text-xs text-gray-400">Posted by {q.author} • {q.time}</span>
            </div>
            <h3 className="text-base font-bold text-white">{q.title}</h3>
            <p className="text-xs text-gray-300">{q.body}</p>
            {q.reply && (
              <div className="p-3 rounded-xl bg-gray-900/80 border border-gray-800 text-xs text-gray-300">
                <span className="text-orange-400 font-bold block mb-1">Mentor Reply (Tech Lead):</span>
                {q.reply}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 7. IOS-06: Suggestions (/interns-os/suggestions)
// ==========================================
export const InternsSuggestionsPage: React.FC = () => {
  const [category, setCategory] = useState('Curriculum & Task Materials');
  const [suggestion, setSuggestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suggestion.trim() || submitting) return;
    setError('');
    setSubmitting(true);
    const res = await apiClient.submitInquiry('/api/interns/suggestions', {
      category,
      suggestion: suggestion.trim()
    });
    setSubmitting(false);
    if (!res.success) {
      setError(res.error || 'Could not submit suggestion.');
      return;
    }
    setSubmitted(true);
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div className="pb-4 border-b border-gray-800">
        <h1 className="text-xl md:text-2xl font-extrabold text-white">Suggestions & Feedback Box</h1>
        <p className="text-xs md:text-sm text-gray-400">Help us improve the workforce platform and internship experience.</p>
      </div>

      {submitted ? (
        <div role="status" className="p-6 rounded-2xl bg-emerald-950/40 border border-emerald-800 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" aria-hidden="true" />
          <h2 className="text-base font-bold text-white">Thank You for Your Feedback!</h2>
          <p className="text-xs text-gray-300">Your suggestion has been logged for our curriculum and operations team review.</p>
          <Button variant="dark" size="sm" onClick={() => { setSubmitted(false); setSuggestion(''); }}>
            Submit Another Suggestion
          </Button>
        </div>
      ) : (
        <form onSubmit={handleFeedback} className="space-y-4">
          {error && (
            <div role="alert" className="p-3 rounded-xl bg-red-950/80 border border-red-700 text-red-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <div>
            <label htmlFor="suggestion-category" className="block text-xs font-bold text-gray-300 mb-1">Feedback Category</label>
            <select
              id="suggestion-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#1f2937] border border-gray-700 text-xs text-white outline-none focus:border-orange-500"
            >
              <option>Curriculum & Task Materials</option>
              <option>Platform Tools & Dashboard</option>
              <option>Mentorship & Review Timing</option>
              <option>Hackathons & Competitions</option>
              <option>Other Suggestions</option>
            </select>
          </div>

          <div>
            <label htmlFor="suggestion-body" className="block text-xs font-bold text-gray-300 mb-1">Your Detailed Suggestion</label>
            <textarea
              id="suggestion-body"
              required
              rows={5}
              value={suggestion}
              onChange={(e) => setSuggestion(e.target.value)}
              placeholder="Share your thoughts, pain points, or ideas for platform improvements..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#1f2937] border border-gray-700 text-xs text-white placeholder-gray-500 outline-none focus:border-orange-500"
            />
          </div>

          <Button type="submit" variant="primary-orange" size="md" disabled={submitting}>
            {submitting ? 'Submitting...' : 'Submit Feedback'}
          </Button>
        </form>
      )}
    </div>
  );
};

// ==========================================
// 8. IOS-07: News (/interns-os/news)
// ==========================================
export const InternsNewsPage: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-gray-800">
        <h2 className="text-xl md:text-2xl font-extrabold text-white">InternOps News & Updates</h2>
        <p className="text-xs md:text-sm text-gray-400">Official news, hackathon announcements, and cohort milestones.</p>
      </div>

      <div className="space-y-4">
        <div className="p-5 rounded-2xl bg-[#1f2937] border border-gray-800 space-y-2">
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-950 text-orange-400 border border-orange-800 uppercase">
            Platform Milestone
          </span>
          <h3 className="text-base font-bold text-white">UpToSkills Completes 9,300+ Career Placements Across India</h3>
          <p className="text-xs text-gray-300 leading-relaxed">
            Over 9,300 engineering and management candidates have been matched with leading tech companies and startups through our AI assessment and internship programs.
          </p>
          <span className="text-[10px] text-gray-500 block">Published 20 Nov 2026</span>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 9. IOS-05: Interview (/interns-os/interview)
// ==========================================
export const InternsInterviewPage: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-gray-800">
        <h2 className="text-xl md:text-2xl font-extrabold text-white">Cohort Interview Preparation</h2>
        <p className="text-xs md:text-sm text-gray-400">Schedule mock interviews, practice placement questions, and get mentor ratings.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-6 rounded-2xl bg-[#1f2937] border border-gray-800 space-y-4">
          <h3 className="text-base font-bold text-white">AI Placement Simulator</h3>
          <p className="text-xs text-gray-300">Experience our 4-step AI video interview simulator with speech-to-text transcript and instant feedback rubric.</p>
          <Link to="/ai-interview" className={getButtonClasses({ variant: 'primary-blue', size: 'sm' })}>
            Launch AI Simulator
          </Link>
        </div>

        <div className="p-6 rounded-2xl bg-[#1f2937] border border-gray-800 space-y-4">
          <h3 className="text-base font-bold text-white">Book Mentor Technical 1:1</h3>
          <p className="text-xs text-gray-300">Book a 45-minute live DSA and System Design mock interview with an industry tech lead.</p>
          <Link to="/interns-os/requests" className={getButtonClasses({ variant: 'primary-orange', size: 'sm' })}>
            Request Mentor Slot
          </Link>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 10. IOS-13: Opportunities (/interns-os/opportunities)
// ==========================================
export const InternsOpportunitiesPage: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-gray-800">
        <h2 className="text-xl md:text-2xl font-extrabold text-white">Career Opportunities & PPOs</h2>
        <p className="text-xs md:text-sm text-gray-400">Exclusive Pre-Placement Offers (PPOs) and full-time hiring partners.</p>
      </div>

      <div className="p-6 rounded-2xl bg-[#1f2937] border border-gray-800 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-emerald-400 px-2 py-0.5 rounded bg-emerald-950 border border-emerald-800">Exclusive Cohort PPO</span>
          <span className="text-xs text-gray-400">Stipend: ₹45,000 / month</span>
        </div>
        <h3 className="text-lg font-bold text-white">Junior AI/ML Engineer — Partner FinTech Corp</h3>
        <p className="text-xs text-gray-300">High-performing interns with 90%+ rubric ratings are fast-tracked to final round executive interviews.</p>
        <Link to="/homejobs" className={getButtonClasses({ variant: 'primary-orange', size: 'sm' })}>
          Explore Openings
        </Link>
      </div>
    </div>
  );
};

// ==========================================
// 11. IOS-03: Forgot Password (/interns-os/forgot-password)
// ==========================================
export const InternsForgotPasswordPage: React.FC = () => {
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    setLoading(true);
    const res = await apiClient.forgotPassword(email);
    setLoading(false);
    if (!res.success) {
      setError(res.error || 'Could not request password reset.');
      return;
    }
    setSubmitted(true);
  };

  return (
    <div className="max-w-md mx-auto py-12 space-y-6">
      <div className="text-center space-y-2">
        <div className="w-12 h-12 rounded-2xl bg-orange-500/10 border border-orange-500/30 flex items-center justify-center text-orange-400 mx-auto">
          <KeyRound className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-black text-white">Forgot Password</h1>
        <p className="text-xs text-gray-400">Enter your registered email to request password reset instructions.</p>
      </div>

      {submitted ? (
        <div role="status" className="p-6 rounded-2xl bg-[#1f2937] border border-gray-800 text-center space-y-3">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Reset Request Accepted</h2>
          <p className="text-xs text-gray-300">If an account exists for {email}, password reset instructions have been dispatched.</p>
          <Link to="/login" className={getButtonClasses({ variant: 'primary-blue', size: 'sm' })}>
            Return to Login
          </Link>
        </div>
      ) : (
        <form onSubmit={handleForgotSubmit} className="p-6 rounded-2xl bg-[#1f2937] border border-gray-800 space-y-4">
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-950/80 border border-red-700 text-red-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <div>
            <label htmlFor="forgot-email" className="block text-xs font-bold text-gray-300 mb-1">Registered Email Address</label>
            <input
              id="forgot-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@college.edu"
              className="w-full px-3.5 py-2.5 rounded-xl bg-gray-900 border border-gray-700 text-xs text-white placeholder-gray-500 outline-none focus:border-orange-500"
            />
          </div>
          <Button type="submit" variant="primary-orange" size="md" className="w-full" disabled={loading}>
            {loading ? 'Sending Request...' : 'Send Reset Instructions'}
          </Button>
          <div className="text-center pt-2">
            <Link to="/login" className="text-xs text-gray-400 hover:text-white">Back to Login</Link>
          </div>
        </form>
      )}
    </div>
  );
};

// ==========================================
// 12. IOS-04: Reset Password (/interns-os/reset-password)
// ==========================================
export const InternsResetPasswordPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const resetToken = searchParams.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    if (!resetToken) {
      setError('A valid password reset token is required in the URL (?token=...).');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    const res = await apiClient.resetPassword(resetToken, password);
    setLoading(false);
    if (!res.success) {
      setError(res.error || 'Could not reset password.');
      return;
    }
    setSuccess(true);
  };

  return (
    <div className="max-w-md mx-auto py-12 space-y-6">
      <div className="text-center space-y-2">
        <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400 mx-auto">
          <Lock className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-black text-white">Reset Password</h1>
        <p className="text-xs text-gray-400">Choose a new secure password for your UpToSkills account.</p>
      </div>

      {success ? (
        <div role="status" className="p-6 rounded-2xl bg-[#1f2937] border border-gray-800 text-center space-y-3">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Password Updated</h2>
          <p className="text-xs text-gray-300">Your password has been updated. You can now sign in with your new password.</p>
          <Link to="/login" className="inline-flex items-center justify-center rounded-lg bg-gradient-to-r from-orange-500 to-orange-600 px-3 py-1.5 text-xs font-medium text-white shadow-md">
            Go to Login
          </Link>
        </div>
      ) : (
        <form onSubmit={handleReset} className="p-6 rounded-2xl bg-[#1f2937] border border-gray-800 space-y-4">
          {!resetToken && (
            <div role="status" className="p-2.5 rounded-lg bg-amber-950/70 border border-amber-700 text-amber-200 text-xs">
              Missing reset token in URL. Open the reset link sent to your email address.
            </div>
          )}
          {error && (
            <div role="alert" className="p-2.5 rounded-lg bg-red-950/80 border border-red-700 text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <div>
            <label htmlFor="reset-password" className="block text-xs font-bold text-gray-300 mb-1">New Password</label>
            <div className="relative">
              <input
                id="reset-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-gray-900 border border-gray-700 text-xs text-white placeholder-gray-500 outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword(prev => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-2.5 p-0.5 text-gray-400 hover:text-white rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <PasswordStrength password={password} className="mt-2" />
          </div>
          <div>
            <label htmlFor="reset-password-confirm" className="block text-xs font-bold text-gray-300 mb-1">Confirm New Password</label>
            <div className="relative">
              <input
                id="reset-password-confirm"
                type={showConfirmPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-gray-900 border border-gray-700 text-xs text-white placeholder-gray-500 outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(prev => !prev)}
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-2.5 top-2.5 p-0.5 text-gray-400 hover:text-white rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <Button type="submit" variant="primary-blue" size="md" className="w-full" disabled={loading}>
            {loading ? 'Updating Password...' : 'Save New Password'}
          </Button>
        </form>
      )}
    </div>
  );
};

// ==========================================
// 13. IOS-47: Verify Email (/interns-os/verify-email)
// ==========================================
export const InternsVerifyEmailPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const verificationToken = searchParams.get('token') ?? '';
  const [status, setStatus] = useState<'idle' | 'verifying' | 'verified' | 'error'>(
    verificationToken ? 'verifying' : 'error'
  );
  const [errorMessage, setErrorMessage] = useState(
    verificationToken ? '' : 'No verification token found in the URL. Open the link from your verification email.'
  );
  const [resendEmail, setResendEmail] = useState('');
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!verificationToken) return;
    let active = true;
    setStatus('verifying');
    apiClient.verifyEmail(verificationToken).then(res => {
      if (!active) return;
      if (res.success) {
        setStatus('verified');
      } else {
        setStatus('error');
        setErrorMessage(res.error || 'Email verification failed.');
      }
    });
    return () => { active = false; };
  }, [verificationToken]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown(prev => (prev > 0 ? prev - 1 : 0)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resendLoading || cooldown > 0) return;
    setResendLoading(true);
    setResendMessage('');
    const res = await apiClient.resendVerification(resendEmail || undefined);
    setResendLoading(false);
    if (res.success) {
      setResendMessage('Verification email sent. Please check your inbox.');
      setCooldown(30);
    } else {
      setResendMessage(res.error || 'Could not resend verification email.');
    }
  };

  return (
    <div className="max-w-md mx-auto py-12 text-center space-y-4">
      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border ${
        status === 'verified'
          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
          : status === 'error'
            ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
            : 'bg-blue-500/10 border-blue-500/30 text-blue-400'
      }`}>
        <Mail className="w-6 h-6" aria-hidden="true" />
      </div>
      <h1 className="text-2xl font-black text-white">Email Verification</h1>
      {status === 'verifying' && (
        <p role="status" className="text-xs md:text-sm text-gray-300">Verifying your email token with the backend server...</p>
      )}
      {status === 'verified' && (
        <p role="status" className="text-xs md:text-sm text-emerald-300">
          Your email address has been verified for the UpToSkills 2026 platform.
        </p>
      )}
      {status === 'error' && (
        <p role="alert" className="text-xs md:text-sm text-amber-300">
          {errorMessage}
        </p>
      )}
      <form onSubmit={handleResend} className="pt-4 space-y-3">
        <div className="text-xs text-gray-400">Didn't receive the email? Request a new verification link.</div>
        <input
          type="email"
          value={resendEmail}
          onChange={e => setResendEmail(e.target.value)}
          placeholder="name@college.edu"
          className="w-full px-3.5 py-2.5 rounded-xl bg-gray-900 border border-gray-700 text-xs text-white placeholder-gray-500 outline-none focus:border-blue-500"
        />
        <Button type="submit" variant="dark" size="sm" disabled={resendLoading || cooldown > 0}>
          {resendLoading ? 'Sending...' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend Verification'}
        </Button>
        {resendMessage && (
          <div role="status" className="text-xs text-gray-300">{resendMessage}</div>
        )}
      </form>
      <div className="pt-4">
        <Link to="/login" className={getButtonClasses({ variant: 'primary-orange', size: 'md' })}>
          Proceed to Sign In
        </Link>
      </div>
    </div>
  );
};

// ==========================================
// 14. IOS-46: Client Error (/interns-os/client-error)
// ==========================================
export const InternsClientErrorPage: React.FC = () => {
  return (
    <div className="max-w-md mx-auto py-12 text-center space-y-4">
      <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto">
        <AlertCircle className="w-6 h-6" />
      </div>
      <h2 className="text-2xl font-black text-white">Diagnostic Client Report</h2>
      <p className="text-xs md:text-sm text-gray-300">
        This route handles client error diagnostic logs and telemetry in accordance with observed bundle error handlers.
      </p>
      <div className="pt-4 flex justify-center gap-3">
        <Link to="/interns-os/dashboard" className={getButtonClasses({ variant: 'primary-blue', size: 'sm' })}>
          Return to Workspace
        </Link>
      </div>
    </div>
  );
};

// ==========================================
// 15. Staff / Admin Protected Boundary Shell (IOS-25, 26, 34, 35, 36, 37, 40, 41, 43, 44)
// ==========================================
interface StaffRestrictedProps {
  routeId: string;
  routeName: string;
  requiredRole: string;
}

export const InternsStaffRestrictedPage: React.FC<StaffRestrictedProps> = ({
  routeId,
  routeName,
  requiredRole
}) => {
  return (
    <div className="max-w-lg mx-auto py-16 text-center space-y-5">
      <div className="w-16 h-16 rounded-3xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto shadow-xl">
        <ShieldAlert className="w-8 h-8" />
      </div>

      <div className="space-y-2">
        <span className="text-[11px] font-mono font-bold text-amber-400 px-3 py-1 rounded-full bg-amber-950/80 border border-amber-800">
          {routeId} • Role Required: {requiredRole}
        </span>
        <h2 className="text-2xl font-black text-white">Staff Authorization Required</h2>
        <p className="text-xs md:text-sm text-gray-300 leading-relaxed">
          Access to <span className="text-white font-semibold">{routeName}</span> is restricted to authorized platform administrators and senior tech leads.
        </p>
      </div>

      <div className="p-4 rounded-xl bg-[#1f2937] border border-gray-800 text-left text-xs text-gray-400 space-y-1.5">
        <div className="font-semibold text-white">Audit Boundary Notice:</div>
        <div>In accordance with audit privacy boundaries, staff administration tools, bulk exports, and cohort management consoles are safely restricted. No elevated session exists in this local prototype.</div>
      </div>

      <div className="pt-2 flex justify-center gap-3">
        <Link to="/interns-os/dashboard" className={getButtonClasses({ variant: 'primary-orange', size: 'md' })}>
          <span className="inline-flex shrink-0"><ArrowLeft className="w-4 h-4" /></span>
          <span>Back to Intern Workspace</span>
        </Link>
      </div>
    </div>
  );
};
