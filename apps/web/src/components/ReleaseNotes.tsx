import { Fragment } from 'react';

/**
 * Renders a GitHub release body. Supports the subset our release notes use:
 * headings (#..######), bullet lists (-, * or +), paragraphs, and inline
 * **bold**, `code` and [text](https://link). Anything else shows as plain
 * text. Never uses dangerouslySetInnerHTML; links are limited to http(s).
 */

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'para'; text: string };

export function parseReleaseNotes(body: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = (): void => {
    if (para.length > 0) blocks.push({ kind: 'para', text: para.join(' ') });
    para = [];
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') {
      flush();
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    const b = /^[-*+]\s+(.*)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ kind: 'heading', level: h[1]!.length, text: h[2]! });
    } else if (b) {
      flush();
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'list') last.items.push(b[1]!);
      else blocks.push({ kind: 'list', items: [b[1]!] });
    } else {
      para.push(line);
    }
  }
  flush();
  return blocks;
}

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;

function Inline({ text }: { text: string }): React.JSX.Element {
  const parts = text.split(INLINE);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={i} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          return (
            <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
              {part.slice(1, -1)}
            </code>
          );
        }
        const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
        if (link) {
          return (
            <a
              key={i}
              href={link[2]}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline-offset-4 hover:underline"
            >
              {link[1]}
            </a>
          );
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

export function ReleaseNotes({ body }: { body: string }): React.JSX.Element {
  const blocks = parseReleaseNotes(body);
  return (
    <div data-testid="release-notes" className="space-y-2 text-sm text-muted-foreground">
      {blocks.map((blk, i) => {
        if (blk.kind === 'heading') {
          return (
            <h3
              key={i}
              className="pt-2 font-display text-xs font-semibold uppercase tracking-wider text-foreground first:pt-0"
            >
              <Inline text={blk.text} />
            </h3>
          );
        }
        if (blk.kind === 'list') {
          return (
            <ul key={i} className="list-disc space-y-1 pl-5 marker:text-primary">
              {blk.items.map((item, j) => (
                <li key={j} className="break-words">
                  <Inline text={item} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="break-words">
            <Inline text={blk.text} />
          </p>
        );
      })}
    </div>
  );
}
