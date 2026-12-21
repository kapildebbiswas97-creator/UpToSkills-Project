import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BookOpen,
  Play,
  Heart,
  Share2,
  ChevronDown,
  ChevronUp,
  Mail,
  Phone,
  MapPin,
  CheckCircle
} from 'lucide-react';
import { PublicHeader } from '../../components/public/PublicHeader';
import { PublicFooter } from '../../components/public/PublicFooter';
import { PublicAIAssistant } from '../../components/ai/PublicAIAssistant';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { apiClient } from '../../services/apiClient';
import { copyTextToClipboard } from '../../utils/clipboard';

const SAMPLE_ARTICLES = [
  {
    slug: 'a-fresh-start-in-harare-inside-india-s-bold-new-squad-changes-for-the-zimbabwe-t20is',
    title: "A Fresh Start in Harare: Inside India's Bold New Squad Changes for the Zimbabwe T20Is",
    category: 'Sports & Strategy',
    date: 'July 2026',
    readTime: '4 min read',
    summary: 'Analyzing leadership shifts, young talents stepping up, and tactical depth in high-stakes tournaments.',
    content: `Cricket and team strategy go hand in hand with technical cohort execution. The lessons of agility, preparation under pressure, and performance under rigorous metrics apply equally to engineering sprints and sport tournaments.`
  },
  {
    slug: 'how-to-crack-data-engineering-interviews-in-2026',
    title: 'How to Crack Data Engineering Interviews in 2026',
    category: 'Career Guide',
    date: 'November 2026',
    readTime: '6 min read',
    summary: 'The essential roadmap: BigQuery, Python ETL, distributed storage, and SQL optimization.',
    content: `Data engineering interviews today test your understanding of end-to-end data systems. Prepare for questions on schema partitioning, event deduplication, and failure recovery.`
  },
  {
    slug: 'why-ai-mock-interviews-are-revolutionizing-placement-drives',
    title: 'Why AI Mock Interviews Are Revolutionizing Placement Drives',
    category: 'AI & Placement',
    date: 'October 2026',
    readTime: '5 min read',
    summary: 'How students are using real-time conversational AI to conquer technical anxiety and secure high-paying placements.',
    content: `Traditional mock interviews are limited by mentor availability. AI interviewers provide unlimited practice sessions with immediate diagnostic feedback.`
  }
];

export const BlogPage: React.FC = () => (
  <div className="min-h-screen bg-[#111827] text-gray-100 flex flex-col">
    <PublicHeader />
    <main id="main-content" tabIndex={-1} className="flex-1 pt-[65px] pb-16">
      <section className="py-16 bg-gradient-to-b from-gray-900 to-[#111827] border-b border-gray-800 text-center">
        <div className="max-w-7xl mx-auto px-4">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-400 text-xs font-bold mb-4">
            <BookOpen className="w-4 h-4" />
            <span>ARTICLES & EDITORIALS</span>
          </div>
          <h1 className="text-3xl md:text-5xl font-extrabold text-white">UpToSkills Knowledge Hub</h1>
          <p className="mt-3 text-gray-300 max-w-2xl mx-auto text-sm md:text-base">
            Expert insights on software engineering careers, hiring trends, algorithmic problem solving, and student success stories.
          </p>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
        {SAMPLE_ARTICLES.map(art => (
          <Card key={art.slug} className="flex flex-col justify-between p-6 group hover:border-blue-500/50">
            <div>
              <div className="text-xs text-blue-400 font-bold uppercase tracking-wider mb-2">{art.category}</div>
              <Link to={`/blog/${encodeURIComponent(art.slug)}`}>
                <h3 className="text-lg font-bold text-white group-hover:text-blue-400 transition-colors line-clamp-2">
                  {art.title}
                </h3>
              </Link>
              <p className="text-xs text-gray-400 mt-2 line-clamp-3 leading-relaxed">{art.summary}</p>
            </div>
            <div className="mt-6 pt-4 border-t border-gray-800 flex items-center justify-between text-xs text-gray-400">
              <span>{art.date} · {art.readTime}</span>
              <Link to={`/blog/${encodeURIComponent(art.slug)}`} className="text-orange-400 font-semibold hover:underline flex items-center gap-1">
                Read →
              </Link>
            </div>
          </Card>
        ))}
      </section>
    </main>
    <PublicFooter />
    <PublicAIAssistant />
  </div>
);

export const BlogPostPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const article = SAMPLE_ARTICLES.find(a => a.slug === slug) || SAMPLE_ARTICLES[0];

  return (
    <div className="min-h-screen bg-[#111827] text-gray-100 flex flex-col">
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 pt-[65px] pb-16">
        <article className="max-w-4xl mx-auto px-4 pt-10">
          <Link to="/blog" className="text-xs text-gray-400 hover:text-white flex items-center gap-1 mb-6">
            ← Back to Articles
          </Link>
          <div className="text-xs font-bold uppercase text-orange-400 tracking-wider mb-2">
            {article.category}
          </div>
          <h1 className="text-3xl md:text-5xl font-extrabold text-white leading-tight">
            {article.title}
          </h1>
          <div className="text-xs text-gray-400 mt-3 pb-8 border-b border-gray-800">
            Published {article.date} · {article.readTime}
          </div>

          <div className="prose prose-invert max-w-none mt-8 text-gray-300 leading-relaxed space-y-6 text-sm md:text-base">
            <p>{article.summary}</p>
            <p>{article.content}</p>
            <p>
              Whether you are preparing for your next technical interview or building your first machine learning project, structured consistency is the key differentiator. Check out our AI Interview and Arena modules to test your skills today.
            </p>
          </div>
        </article>
      </main>
      <PublicFooter />
      <PublicAIAssistant />
    </div>
  );
};

export const BlogShortsPage: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  const SHORTS_DATA = [
    {
      id: '1794458447648657',
      title: 'Automation can’t replace reinvention.',
      date: '19/12/2025',
      author: 'UptoSkills',
      description: 'Worried about automation? Don’t be. The real job security isn’t your role—it’s your ability to reinvent yourself. Stay change-ready, and the future has to keep up with you.',
      views: '12.4K',
      likes: 842
    },
    {
      id: '1794458447648658',
      title: 'Internships aren’t “someday” anymore—they’re one scan away. 🚀',
      date: '19/12/2025',
      author: 'UptoSkills',
      description: 'Sit with your friends today, land offers tomorrow. Get ready to turn college chit-chat into career moves.',
      views: '18.9K',
      likes: 1240
    },
    {
      id: '1794458447648659',
      title: 'Learn. Grow. Upskill. Repeat. 🌱📚',
      date: '19/12/2025',
      author: 'UptoSkills',
      description: 'Turn curiosity into career upgrades—one skill at a time. Ready to level up with UptoSkills, or still stuck on “maybe later”?',
      views: '15.2K',
      likes: 954
    }
  ];

  const currentIndex = Math.max(0, SHORTS_DATA.findIndex(s => s.id === id));
  const [index, setIndex] = useState(currentIndex >= 0 ? currentIndex : 0);
  const currentShort = SHORTS_DATA[index] || SHORTS_DATA[0];

  const [likes, setLikes] = useState(currentShort.likes);
  const [hasLiked, setHasLiked] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const toggleLike = () => {
    setLikes(prev => hasLiked ? prev - 1 : prev + 1);
    setHasLiked(!hasLiked);
  };

  const handleNext = () => {
    if (index < SHORTS_DATA.length - 1) {
      setIndex(index + 1);
      setLikes(SHORTS_DATA[index + 1].likes);
      setHasLiked(false);
    }
  };

  const handlePrev = () => {
    if (index > 0) {
      setIndex(index - 1);
      setLikes(SHORTS_DATA[index - 1].likes);
      setHasLiked(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#111827] text-gray-100 flex flex-col font-sans">
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 pt-[65px] pb-16 flex items-center justify-center p-4">
        {/* Vertical short video player card */}
        <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-700/80 overflow-hidden shadow-2xl relative">
          <div className="h-[520px] bg-gradient-to-b from-blue-950 via-slate-900 to-black flex flex-col justify-between p-6 relative">
            {/* Top label */}
            <div className="flex items-center justify-between text-xs text-gray-300 z-10">
              <span className="bg-orange-500/90 text-white font-bold px-2.5 py-0.5 rounded-full text-[10px]">
                SHORTS
              </span>
              <span className="text-slate-400 font-mono text-[11px]">{index + 1} of {SHORTS_DATA.length}</span>
            </div>

            {/* Video mockup visual center */}
            <div className="text-center space-y-3 z-10 my-auto">
              <div
                onClick={() => setIsPlaying(!isPlaying)}
                className="w-16 h-16 rounded-full bg-orange-500/20 border border-orange-400 flex items-center justify-center text-orange-400 mx-auto shadow-lg shadow-orange-500/20 cursor-pointer hover:scale-110 transition-transform"
              >
                <Play className="w-8 h-8 fill-current ml-1" />
              </div>
              <h3 className="text-base font-bold text-white px-2 leading-snug">
                {currentShort.title}
              </h3>
              <p className="text-xs text-slate-300 px-3 line-clamp-3 leading-relaxed">
                {currentShort.description}
              </p>
              <div className="text-[11px] text-amber-400 font-mono">
                {isPlaying ? 'â–¶ Playing Short Video...' : 'Tap to Play Snippet'}
              </div>
            </div>

            {/* Action sidebar on right */}
            <div className="absolute right-4 bottom-24 flex flex-col items-center gap-4 z-20">
              <button onClick={toggleLike} className="flex flex-col items-center text-xs text-gray-300 hover:text-white">
                <div className={`p-2.5 rounded-full ${hasLiked ? 'bg-red-600 text-white' : 'bg-gray-800 text-gray-300'}`}>
                  <Heart className={`w-5 h-5 ${hasLiked ? 'fill-current' : ''}`} />
                </div>
                <span className="text-[10px] mt-1 font-semibold">{likes}</span>
              </button>
              <button
                onClick={() => {
                  void copyTextToClipboard(window.location.href).then(copied => {
                    alert(copied ? 'Short link copied to clipboard!' : 'Could not copy the link. Copy it from the address bar instead.');
                  });
                }}
                className="flex flex-col items-center text-xs text-gray-300 hover:text-white"
              >
                <div className="p-2.5 rounded-full bg-gray-800 text-gray-300">
                  <Share2 className="w-5 h-5" />
                </div>
                <span className="text-[10px] mt-1 font-semibold">Share</span>
              </button>
            </div>

            {/* Navigation Buttons */}
            <div className="flex items-center justify-between z-10 py-2 border-t border-slate-800">
              <button
                onClick={handlePrev}
                disabled={index === 0}
                className="text-xs text-slate-400 hover:text-white disabled:opacity-30 font-semibold"
              >
                ← Previous
              </button>
              <button
                onClick={handleNext}
                disabled={index === SHORTS_DATA.length - 1}
                className="text-xs text-blue-400 hover:text-blue-300 disabled:opacity-30 font-semibold"
              >
                Next Short →
              </button>
            </div>

            {/* Bottom info */}
            <div className="z-10 pt-2 border-t border-slate-800 text-xs text-gray-300 flex items-center justify-between">
              <div>
                <div className="font-bold text-white text-xs">{currentShort.author}</div>
                <div className="text-[10px] text-gray-400">{currentShort.date} · {currentShort.views} views</div>
              </div>
              <Link to="/intern-with-uptoskills" className="text-[11px] text-orange-400 hover:underline font-semibold">
                Apply Internships →
              </Link>
            </div>
          </div>
        </div>
      </main>
      <PublicFooter />
      <PublicAIAssistant />
    </div>
  );
};

export const HelpCenterPage: React.FC = () => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const faqs = [
    { q: "How do I participate in skill leagues?", a: "Navigate to the Leagues section, choose a topic such as Python, DSA, or HTML, and click Explore League. You can start completing missions immediately." },
    { q: "Are AI Mock Interviews free?", a: "All registered candidates receive free monthly practice sessions. UpToSkills Pro members unlock unlimited sessions and detailed video analysis." },
    { q: "How does my application reach partner companies?", a: "When you apply for a job or internship on UpToSkills, your verified assessment score and profile are transmitted directly to the recruiter's candidate dashboard." },
    { q: "What is the UpToSkills Interns OS?", a: "Interns OS is our dedicated workforce management platform for active cohort interns to track tasks, log daily attendance, review mentor feedback, and receive verified certificates." }
  ];

  return (
    <div className="min-h-screen bg-[#111827] text-gray-100 flex flex-col">
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 pt-[65px] pb-16">
        <section className="py-16 bg-gradient-to-b from-gray-900 to-[#111827] border-b border-gray-800 text-center">
          <div className="max-w-7xl mx-auto px-4">
            <h1 className="text-3xl md:text-5xl font-extrabold text-white">Guides & Frequently Asked Questions</h1>
            <p className="mt-3 text-gray-300 max-w-xl mx-auto text-sm md:text-base">
              Find instant answers to common questions about accounts, leagues, tests, and internship workflows.
            </p>
          </div>
        </section>

        <section className="max-w-3xl mx-auto px-4 mt-12 space-y-4">
          {faqs.map((f, i) => (
            <div key={i} className="rounded-xl bg-[#1f2937] border border-gray-800 overflow-hidden">
              <button
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
                className="w-full text-left p-4 sm:p-5 flex items-center justify-between font-bold text-sm md:text-base text-white hover:text-orange-400 transition-colors"
              >
                <span>{f.q}</span>
                {openFaq === i ? <ChevronUp className="w-4 h-4 shrink-0 text-orange-400" /> : <ChevronDown className="w-4 h-4 shrink-0 text-gray-400" />}
              </button>
              {openFaq === i && (
                <div className="px-5 pb-5 text-xs md:text-sm text-gray-300 leading-relaxed border-t border-gray-800/60 pt-3">
                  {f.a}
                </div>
              )}
            </div>
          ))}
        </section>
      </main>
      <PublicFooter />
      <PublicAIAssistant />
    </div>
  );
};

export const SupportPage: React.FC = () => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const handleInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    const res = await apiClient.submitInquiry('/api/support/inquiries', {
      name: name.trim(),
      email: email.trim(),
      message: message.trim()
    });
    setSubmitting(false);
    if (!res.success) {
      setError(res.error || 'Could not submit inquiry right now.');
      return;
    }
    setSent(true);
  };

  return (
    <div className="min-h-screen bg-[#111827] text-gray-100 flex flex-col">
      <PublicHeader />
      <main id="main-content" className="flex-1 pt-[65px] pb-16">
        <section className="py-16 bg-gradient-to-b from-gray-900 to-[#111827] border-b border-gray-800 text-center">
          <div className="max-w-7xl mx-auto px-4">
            <h1 className="text-3xl md:text-5xl font-extrabold text-white">Contact & Support Desk</h1>
            <p className="mt-3 text-gray-300 max-w-xl mx-auto text-sm md:text-base">
              Have questions regarding our college partnerships or corporate drives? Our team is here to assist.
            </p>
          </div>
        </section>

        <section className="max-w-4xl mx-auto px-4 mt-12 grid grid-cols-1 md:grid-cols-2 gap-8">
          <Card className="p-6 md:p-8 space-y-4">
            <h2 className="text-xl font-bold text-white border-b border-gray-800 pb-3">Get in Touch</h2>
            <div className="space-y-3 text-xs md:text-sm text-gray-300">
              <div className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-orange-400 shrink-0" aria-hidden="true" />
                <span>Palam, New Delhi - 110045, India</span>
              </div>
              <div className="flex items-center gap-3">
                <Mail className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
                <a href="mailto:info@uptoskills.com" className="hover:text-white">info@uptoskills.com</a>
              </div>
              <div className="flex items-center gap-3">
                <Phone className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
                <a href="tel:+919319772294" className="hover:text-white">+91-9319772294</a>
              </div>
            </div>
          </Card>

          <Card className="p-6 md:p-8">
            {sent ? (
              <div role="status" className="text-center py-8 space-y-3">
                <CheckCircle className="w-12 h-12 text-emerald-400 mx-auto" aria-hidden="true" />
                <h3 className="text-lg font-bold text-white">Message Sent!</h3>
                <p className="text-xs text-gray-300">Your inquiry has been submitted to the UpToSkills support desk.</p>
                <Button type="button" variant="dark" size="sm" onClick={() => { setSent(false); setMessage(''); }}>
                  Send Another Inquiry
                </Button>
              </div>
            ) : (
              <form onSubmit={handleInquiry} className="space-y-3 text-xs">
                {error && (
                  <div role="alert" className="p-3 rounded-lg bg-red-950/70 border border-red-800 text-red-200">
                    {error}
                  </div>
                )}
                <div>
                  <label htmlFor="support-name" className="block text-gray-300 font-semibold mb-1">Your Name</label>
                  <input id="support-name" type="text" required value={name} onChange={e => setName(e.target.value)} placeholder="Full name" className="w-full px-3 py-2 rounded-lg bg-gray-900 border border-gray-700 text-white outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label htmlFor="support-email" className="block text-gray-300 font-semibold mb-1">Email</label>
                  <input id="support-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@email.com" className="w-full px-3 py-2 rounded-lg bg-gray-900 border border-gray-700 text-white outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label htmlFor="support-message" className="block text-gray-300 font-semibold mb-1">Message</label>
                  <textarea id="support-message" rows={3} required value={message} onChange={e => setMessage(e.target.value)} placeholder="How can we help?" className="w-full px-3 py-2 rounded-lg bg-gray-900 border border-gray-700 text-white outline-none focus:border-blue-500 resize-none" />
                </div>
                <Button type="submit" variant="primary-orange" size="sm" fullWidth disabled={submitting}>
                  {submitting ? 'Sending...' : 'Send Inquiry'}
                </Button>
              </form>
            )}
          </Card>
        </section>
      </main>
      <PublicFooter />
      <PublicAIAssistant />
    </div>
  );
};

export const LegalPage: React.FC<{ policyType: 'terms' | 'privacy' | 'shipping' | 'cancellation' }> = ({ policyType }) => {
  const titles = {
    terms: 'Terms & Conditions',
    privacy: 'Privacy Policy',
    shipping: 'Shipping & Delivery Policy',
    cancellation: 'Cancellation & Refund Policy'
  };

  return (
    <div className="min-h-screen bg-[#111827] text-gray-100 flex flex-col">
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 pt-[65px] pb-16">
        <div className="max-w-4xl mx-auto px-4 pt-12">
          <h1 className="text-3xl md:text-4xl font-extrabold text-white border-b border-gray-800 pb-4">
            {titles[policyType]}
          </h1>
          <div className="prose prose-invert max-w-none mt-6 text-xs md:text-sm text-gray-300 leading-relaxed space-y-4">
            <p>
              Welcome to UpToSkills. This document governs your access to our public website, AI mock assessments, skill leagues, and internship programs.
            </p>
            <h3 className="text-base font-bold text-white pt-2">1. Acceptance of Terms</h3>
            <p>
              By accessing or using UpToSkills, you agree to be bound by these policies. Users must be enrolled students, recent graduates, or authorized corporate recruiters.
            </p>
            <h3 className="text-base font-bold text-white pt-2">2. Data Privacy & Integrity</h3>
            <p>
              We protect candidate assessment scores and test records. Users agree not to attempt reverse-engineering, proctoring bypass, or unauthorized automated submissions.
            </p>
            <h3 className="text-base font-bold text-white pt-2">3. Subscription & Refunds</h3>
            <p>
              Digital subscription entitlements for UpToSkills Pro are delivered electronically immediately upon verification. For inquiries, reach out to info@uptoskills.com.
            </p>
          </div>
        </div>
      </main>
      <PublicFooter />
      <PublicAIAssistant />
    </div>
  );
};
