/**
 * Pieces shared by the Playground and the evaluation results: an answer's text
 * with its light formatting, and the avatars of a conversation.
 */
import * as React from 'react';
import { Bot, User } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * An answer's text with the light formatting models write: **bold**, `code`,
 * bullet and numbered lists, headings, paragraphs. Built as elements (never as HTML).
 */
export function Formatted({ text }: { text: string }) {
  const inline = (s: string, key: string) =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
      p.startsWith('**') && p.endsWith('**') ? (
        <strong key={key + i}>{p.slice(2, -2)}</strong>
      ) : p.startsWith('`') && p.endsWith('`') ? (
        <code key={key + i} className="rounded bg-surface-sunken px-1 font-mono text-[12.5px]">
          {p.slice(1, -1)}
        </code>
      ) : (
        <React.Fragment key={key + i}>{p}</React.Fragment>
      ),
    );
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const L = list;
    blocks.push(
      L.ordered ? (
        <ol key={'b' + blocks.length} className="ml-5 list-decimal space-y-1">{L.items.map((t, i) => <li key={i}>{inline(t, 'o' + i)}</li>)}</ol>
      ) : (
        <ul key={'b' + blocks.length} className="ml-5 list-disc space-y-1">{L.items.map((t, i) => <li key={i}>{inline(t, 'u' + i)}</li>)}</ul>
      ),
    );
    list = null;
  };
  for (const line of text.split('\n')) {
    const b = /^\s*[-*•]\s+(.*)$/.exec(line);
    const n = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (b || n) {
      const ordered = !!n;
      if (!list || list.ordered !== ordered) {
        flush();
        list = { ordered, items: [] };
      }
      list.items.push((b ?? n)![1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    blocks.push(h ? <div key={'b' + blocks.length} className="font-semibold text-ink-strong">{inline(h[1], 'h')}</div> : <p key={'b' + blocks.length}>{inline(line, 'p' + blocks.length)}</p>);
  }
  flush();
  return <div className="flex flex-col gap-2 text-[14px] leading-relaxed text-ink-strong [&_p]:m-0">{blocks}</div>;
}

export const Avatar = ({ who }: { who: 'user' | 'agent' }) => (
  <span className={cn('grid h-8 w-8 flex-none place-items-center rounded-full', who === 'user' ? 'bg-surface-sunken text-ink-muted' : 'bg-brand text-white')}>
    {who === 'user' ? <User size={15} /> : <Bot size={15} />}
  </span>
);
