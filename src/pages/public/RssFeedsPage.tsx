import React, { useState } from 'react';
import { PublicHeader } from '../../components/public/PublicHeader';
import { PublicFooter } from '../../components/public/PublicFooter';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import {
  Rss,
  Copy,
  Check,
  FileCode,
  BookOpen,
  Briefcase,
  Calendar,
  Trophy,
  Sparkles
} from 'lucide-react';
import { copyTextToClipboard } from '../../utils/clipboard';

interface FeedItem {
  id: string;
  name: string;
  desc: string;
  url: string;
  icon: any;
  itemsCount: number;
}

export const RssFeedsPage: React.FC = () => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [xmlModal, setXmlModal] = useState<FeedItem | null>(null);

  const FEEDS: FeedItem[] = [
    {
      id: 'all',
      name: 'Uptoskills — Latest Activity',
      desc: 'Everything in one feed: blogs, jobs, internships, events, student events, and leagues.',
      url: 'https://uptoskills.com/rss/all.xml',
      icon: Sparkles,
      itemsCount: 120
    },
    {
      id: 'blog',
      name: 'Blog',
      desc: 'Latest articles on AI tools, resume building, interview prep, and career insights.',
      url: 'https://uptoskills.com/rss/blog.xml',
      icon: BookOpen,
      itemsCount: 45
    },
    {
      id: 'jobs',
      name: 'Jobs & Internships',
      desc: 'New openings across software engineering, data, marketing, and apprentice roles.',
      url: 'https://uptoskills.com/rss/jobs.xml',
      icon: Briefcase,
      itemsCount: 535
    },
    {
      id: 'events',
      name: 'Events & Hackathons',
      desc: 'Active competitions, Startupthon announcements, and national tech leagues.',
      url: 'https://uptoskills.com/rss/events.xml',
      icon: Calendar,
      itemsCount: 65
    },
    {
      id: 'leagues',
      name: 'Leagues & Challenges',
      desc: 'Daily Arena coding releases, quest milestones, and XP updates.',
      url: 'https://uptoskills.com/rss/leagues.xml',
      icon: Trophy,
      itemsCount: 30
    }
  ];

  const handleCopy = (id: string, url: string) => {
    void copyTextToClipboard(url).then(copied => {
      if (!copied) return;
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    });
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col font-sans">
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-12 w-full">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <div className="w-12 h-12 rounded-2xl bg-orange-500/10 text-orange-400 flex items-center justify-center mx-auto mb-4 border border-orange-500/20">
            <Rss className="w-6 h-6" />
          </div>
          <h1 className="text-3xl md:text-5xl font-extrabold text-white mb-3">RSS Feeds</h1>
          <p className="text-xs md:text-sm text-slate-300 leading-relaxed">
            Subscribe to Uptoskills updates in your feed reader — no account or inbox needed.
          </p>
        </div>

        <div className="space-y-4 mb-16">
          {FEEDS.map(feed => (
            <Card key={feed.id} className="p-5 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-slate-800 text-blue-400 flex items-center justify-center shrink-0 border border-slate-700">
                  <feed.icon className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <h2 className="text-base font-bold text-white">{feed.name}</h2>
                    <Badge variant="secondary" className="text-[10px]">{feed.itemsCount} items</Badge>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed mb-2">{feed.desc}</p>
                  <code className="text-[11px] font-mono text-slate-500 break-all bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                    {feed.url}
                  </code>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                <Button
                  variant="secondary"
                  onClick={() => setXmlModal(feed)}
                  className="text-xs py-1.5 px-3 flex items-center gap-1.5"
                >
                  <FileCode className="w-3.5 h-3.5" />
                  Preview XML
                </Button>
                <Button
                  variant="primary"
                  onClick={() => handleCopy(feed.id, feed.url)}
                  className="text-xs py-1.5 px-3 flex items-center gap-1.5"
                >
                  {copiedId === feed.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy URL
                    </>
                  )}
                </Button>
              </div>
            </Card>
          ))}
        </div>

        {/* Reader Instructions */}
        <section className="bg-slate-900/60 p-8 rounded-2xl border border-slate-800">
          <h3 className="text-lg font-bold text-white mb-3">How to use these RSS Feeds</h3>
          <p className="text-xs text-slate-300 leading-relaxed mb-4">
            Copy any feed URL above and paste it into modern RSS readers such as Feedly, NetNewsWire, Inoreader, or Thunderbird. Your feed reader will automatically poll our endpoints for new job postings, competitions, and editorial blog posts without requiring email subscriptions.
          </p>
        </section>
      </main>

      {/* XML Preview Modal */}
      {xmlModal && (
        <Modal isOpen={true} onClose={() => setXmlModal(null)} title={`${xmlModal.name} — RSS 2.0 XML`}>
          <div className="space-y-4">
            <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl max-h-80 overflow-y-auto">
              <pre className="text-[11px] font-mono text-emerald-400 whitespace-pre-wrap leading-relaxed">
{`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlModal.name} | Uptoskills</title>
    <link>https://uptoskills.com</link>
    <description>${xmlModal.desc}</description>
    <language>en-us</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <item>
      <title>Latest Update in ${xmlModal.name}</title>
      <link>${xmlModal.url}</link>
      <guid isPermaLink="true">${xmlModal.url}/item-1</guid>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <description>Automated syndicated feed item from UptoSkills platform.</description>
    </item>
  </channel>
</rss>`}
              </pre>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setXmlModal(null)} className="text-xs">
                Close Preview
              </Button>
              <Button
                variant="primary"
                onClick={() => handleCopy(xmlModal.id, xmlModal.url)}
                className="text-xs"
              >
                Copy Feed URL
              </Button>
            </div>
          </div>
        </Modal>
      )}

      <PublicFooter />
    </div>
  );
};
