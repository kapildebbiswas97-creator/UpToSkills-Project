import React, { useState } from 'react';
import { Download, Sparkles, Check } from 'lucide-react';
import { Button } from '../common/Button';
import { copyTextToClipboard } from '../../utils/clipboard';

export const InteractiveResumeBuilder: React.FC = () => {
  const [name, setName] = useState('Alex Mercer');
  const [role, setRole] = useState('Data Engineer & Cloud Analytics');
  const [email, setEmail] = useState('alex.mercer@example.com');
  const [skills, setSkills] = useState('Python, SQL, BigQuery, Docker, ETL Pipelines, PyTorch');
  const [summary, setSummary] = useState(
    'Self-driven Data Engineer passionate about high-throughput streaming systems and automated ETL pipelines. Built 10+ end-to-end data pipelines with 99.9% uptime.'
  );
  const [activeTemplate, setActiveTemplate] = useState<'modern' | 'minimal' | 'bold'>('modern');
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const text = `${name}\n${role}\n${email}\n\nSUMMARY\n${summary}\n\nSKILLS\n${skills}`;
    void copyTextToClipboard(text).then(copied => {
      if (!copied) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="rounded-2xl bg-[#1f2937] border border-gray-700 p-6 md:p-8 shadow-xl">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Inputs */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-gray-700">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-orange-400" />
              <span>Resume Builder</span>
            </h3>
            <span className="text-xs text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800">
              ATS Score: 96%
            </span>
          </div>

          <div className="flex gap-2 pb-2">
            {(['modern', 'minimal', 'bold'] as const).map(t => (
              <button
                key={t}
                onClick={() => setActiveTemplate(t)}
                className={`text-xs capitalize font-semibold px-3 py-1.5 rounded-lg border transition-all ${
                  activeTemplate === t
                    ? 'bg-orange-500 text-white border-orange-400'
                    : 'bg-gray-800 text-gray-300 border-gray-700 hover:bg-gray-750'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-gray-900 border border-gray-700 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">Target Job Title</label>
              <input
                type="text"
                value={role}
                onChange={e => setRole(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-gray-900 border border-gray-700 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-gray-900 border border-gray-700 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">Key Skills (comma-separated)</label>
              <input
                type="text"
                value={skills}
                onChange={e => setSkills(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-gray-900 border border-gray-700 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">Executive Summary</label>
              <textarea
                value={summary}
                onChange={e => setSummary(e.target.value)}
                rows={3}
                className="w-full px-3 py-2 rounded-lg bg-gray-900 border border-gray-700 text-xs text-white focus:outline-none focus:border-blue-500 resize-none leading-relaxed"
              />
            </div>
          </div>

          <div className="pt-2 flex gap-3">
            <Button variant="primary-orange" size="sm" onClick={handleCopy} leftIcon={copied ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}>
              {copied ? 'Copied Resume!' : 'Copy Formatted Resume'}
            </Button>
          </div>
        </div>

        {/* Right Preview */}
        <div className="lg:col-span-7">
          <div className="rounded-xl bg-white text-gray-900 p-6 md:p-8 shadow-2xl min-h-[420px] font-sans flex flex-col justify-between">
            <div>
              {/* Header */}
              <div className={`pb-4 border-b ${activeTemplate === 'bold' ? 'border-orange-500' : 'border-gray-300'}`}>
                <h1 className="text-2xl font-black tracking-tight text-gray-900 uppercase">
                  {name || 'Your Name'}
                </h1>
                <div className="text-sm font-bold text-orange-600 mt-0.5">
                  {role || 'Target Role'}
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  {email} · Portfolio: uptoskills.com/u/verified
                </div>
              </div>

              {/* Summary */}
              <div className="mt-4">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">
                  Professional Summary
                </h2>
                <p className="text-xs text-gray-600 leading-relaxed">
                  {summary}
                </p>
              </div>

              {/* Skills */}
              <div className="mt-4">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-2">
                  Technical Core Competencies
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {skills.split(',').map((s, i) => (
                    <span key={i} className="text-[11px] font-medium bg-gray-100 text-gray-800 px-2 py-0.5 rounded border border-gray-200">
                      {s.trim()}
                    </span>
                  ))}
                </div>
              </div>

              {/* Experience Mock */}
              <div className="mt-4">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-2">
                  Work Experience
                </h2>
                <div className="space-y-2">
                  <div>
                    <div className="flex justify-between items-baseline text-xs font-bold text-gray-900">
                      <span>Data Engineering Intern · UptoSkills Cohort</span>
                      <span className="text-gray-500 font-normal">2026 - Present</span>
                    </div>
                    <p className="text-[11px] text-gray-600 mt-0.5">
                      • Engineered scalable data pipelines in Python and SQL handling 50k+ daily events.
                      • Designed BigQuery partitioning and schema validation with automated testing.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Resume Footer */}
            <div className="mt-6 pt-3 border-t border-gray-200 text-[10px] text-gray-400 flex items-center justify-between">
              <span>Verified via UpToSkills AI Resume Architect</span>
              <span>Target Standard: ATS Compatible 2026</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
