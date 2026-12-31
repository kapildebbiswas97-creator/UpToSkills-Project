import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { sanitizeHttpUrl } from '../../services/runtimeConfig';
import { copyTextToClipboard } from '../../utils/clipboard';

interface SafeMarkdownRendererProps {
  content: string;
}

const CodeBlock: React.FC<{ language?: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = () => {
    void copyTextToClipboard(code).then(copied => {
      if (!copied) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="my-2 rounded-lg overflow-hidden border border-gray-700 bg-gray-950">
      <div className="flex items-center justify-between px-3 py-1.5 bg-gray-900 border-b border-gray-800 text-[10px] text-gray-400">
        <span className="font-mono uppercase">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopyCode}
          aria-label="Copy code block"
          className="inline-flex items-center gap-1 text-gray-300 hover:text-white focus:outline-none focus:ring-1 focus:ring-blue-500 rounded px-1.5 py-0.5"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[11px] leading-relaxed font-mono text-gray-100">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*.*?\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="text-white font-semibold">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="px-1 py-0.5 rounded bg-gray-900 border border-gray-700 text-blue-300 font-mono text-[11px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const label = linkMatch[1];
      const rawHref = linkMatch[2].trim();
      const safeExternal = sanitizeHttpUrl(rawHref);
      const isInternal = rawHref.startsWith('/') && !rawHref.startsWith('//') && !rawHref.includes('\\');
      if (safeExternal) {
        return (
          <a
            key={i}
            href={safeExternal}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-400 underline hover:text-blue-300"
          >
            {label}
          </a>
        );
      }
      if (isInternal) {
        return (
          <a key={i} href={rawHref} className="text-blue-400 underline hover:text-blue-300">
            {label}
          </a>
        );
      }
      return label;
    }
    return part;
  });
}

export const SafeMarkdownRenderer: React.FC<SafeMarkdownRendererProps> = ({ content }) => {
  const segments = content.split(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g);
  const elements: React.ReactNode[] = [];

  for (let i = 0; i < segments.length; i += 3) {
    const plainChunk = segments[i] ?? '';
    const lang = segments[i + 1];
    const code = segments[i + 2];

    if (plainChunk) {
      const lines = plainChunk.split('\n');
      let listType: 'ul' | 'ol' | null = null;
      let listItems: React.ReactNode[] = [];
      let listStartKey = '';

      const flushList = () => {
        if (!listType || listItems.length === 0) return;
        if (listType === 'ul') {
          elements.push(
            <ul key={`ul-${listStartKey}`} className="list-disc pl-5 space-y-1 text-gray-200">
              {listItems}
            </ul>
          );
        } else {
          elements.push(
            <ol key={`ol-${listStartKey}`} className="list-decimal pl-5 space-y-1 text-gray-200">
              {listItems}
            </ol>
          );
        }
        listType = null;
        listItems = [];
      };

      let lineIdx = 0;
      while (lineIdx < lines.length) {
        const line = lines[lineIdx];
        const key = `${i}-${lineIdx}`;
        const nextLine = lines[lineIdx + 1];
        if (
          line.includes('|') &&
          nextLine &&
          /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(nextLine)
        ) {
          flushList();
          const parseRow = (row: string) => row
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map(cell => cell.trim());
          const headers = parseRow(line);
          const tableRows: string[][] = [];
          lineIdx += 2;
          while (lineIdx < lines.length && lines[lineIdx].includes('|') && lines[lineIdx].trim()) {
            tableRows.push(parseRow(lines[lineIdx]));
            lineIdx += 1;
          }
          elements.push(
            <div key={`table-${key}`} className="assistant-markdown-table-wrap my-2 overflow-x-auto">
              <table className="assistant-markdown-table w-full border-collapse text-left">
                <thead>
                  <tr>
                    {headers.map((header, headerIndex) => (
                      <th key={headerIndex} className="border px-2.5 py-1.5 font-semibold">
                        {renderInlineMarkdown(header)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <td key={cellIndex} className="border px-2.5 py-1.5 align-top">
                          {renderInlineMarkdown(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
          continue;
        }
        if (line.startsWith('- ')) {
          if (listType !== 'ul') {
            flushList();
            listType = 'ul';
            listStartKey = key;
          }
          listItems.push(
            <li key={key} className="leading-relaxed">
              {renderInlineMarkdown(line.slice(2))}
            </li>
          );
          lineIdx += 1;
          continue;
        }
        if (/^\d+\.\s/.test(line)) {
          if (listType !== 'ol') {
            flushList();
            listType = 'ol';
            listStartKey = key;
          }
          listItems.push(
            <li key={key} className="leading-relaxed">
              {renderInlineMarkdown(line.replace(/^\d+\.\s/, ''))}
            </li>
          );
          lineIdx += 1;
          continue;
        }

        flushList();
        if (line.startsWith('> ')) {
          elements.push(
            <blockquote key={key} className="assistant-markdown-blockquote my-2 border-l-2 pl-3 italic">
              {renderInlineMarkdown(line.slice(2))}
            </blockquote>
          );
        } else if (line.startsWith('### ')) {
          elements.push(
            <h4 key={key} className="font-bold text-white text-xs mt-2 mb-1">
              {line.slice(4)}
            </h4>
          );
        } else if (line.startsWith('## ')) {
          elements.push(
            <h3 key={key} className="font-bold text-white text-sm mt-2 mb-1">
              {line.slice(3)}
            </h3>
          );
        } else if (line.trim() === '') {
          elements.push(<div key={key} className="h-1.5" />);
        } else {
          elements.push(
            <p key={key} className="leading-relaxed break-words">
              {renderInlineMarkdown(line)}
            </p>
          );
        }
        lineIdx += 1;
      }

      flushList();
    }

    if (code !== undefined) {
      elements.push(<CodeBlock key={`code-${i}`} language={lang} code={code.trimEnd()} />);
    }
  }

  return <div className="assistant-markdown space-y-1">{elements}</div>;
};
