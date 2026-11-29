import { NextResponse } from 'next/server';
import { z } from 'zod';
import { searchAudiobooks } from '@/server/integrations/audnex';
import { providerErrorMessage } from '@/server/discover/provider-errors';
import {
  nameMatch,
  normalizeSeriesName,
  stripEditionTag,
} from '@/server/integrations/book-series/match';

export const dynamic = 'force-dynamic';

const QuerySchema = z.object({
  title: z.string().min(1),
  author: z.string().optional().default(''),
});

export type ResolveAudiobookResult = {
  asin: string;
  title: string;
  author: string | null;
  coverUrl: string | null;
} | null;

/**
 * Resolves an Audible ASIN for a no-ASIN audiobook discover tile (NYT /
 * LibriVox / iTunes). Searches Audible via Audnex for "title author" and returns
 * the first hit whose title (edition tag and subtitle ignored) matches and, when
 * both sides name one, whose author matches; `null` otherwise. Such tiles often
 * exist because Audible lacks the book, so an unchecked top hit would attach
 * another book's ASIN, title and cover. On `null` the add flow adds the tile
 * title-keyed with its own metadata.
 */
function titleMatches(hitTitle: string, title: string): boolean {
  const hit = stripEditionTag(hitTitle);
  const want = stripEditionTag(title);
  if (nameMatch(hit, want)) return true;
  // Tolerate a generic descriptor subtitle ("Title: A Novel") on one side only.
  // A real subtitle ("Dune: Messiah") must match in full, or book 2 would accept
  // book 1's hit.
  const split = (s: string): { head: string; sub: string } => {
    const i = s.indexOf(':');
    return i < 0
      ? { head: s, sub: '' }
      : { head: s.slice(0, i).trim(), sub: s.slice(i + 1).trim() };
  };
  const generic = (sub: string): boolean => GENERIC_SUBTITLE.test(sub);
  const h = split(hit);
  const w = split(want);
  if (h.sub && !w.sub && generic(h.sub)) return nameMatch(h.head, w.head);
  if (w.sub && !h.sub && generic(w.sub)) return nameMatch(w.head, h.head);
  return false;
}

const GENERIC_SUBTITLE =
  /^(?:a|an)\s+(?:[\w-]+\s+){0,2}(?:novel|novella|memoir|thriller|mystery|story|tale|romance|saga|biography|history)\b/i;

function authorMatches(hitAuthor: string | null, author: string): boolean {
  if (!author.trim() || !hitAuthor) return true;
  const a = normalizeSeriesName(hitAuthor);
  const b = normalizeSeriesName(author);
  return a.includes(b) || b.includes(a);
}

function isSameBook(
  hit: { title: string; author: string | null },
  title: string,
  author: string,
): boolean {
  return titleMatches(hit.title, title) && authorMatches(hit.author, author);
}

export async function GET(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const parsed = QuerySchema.safeParse({
    title: url.searchParams.get('title') ?? undefined,
    author: url.searchParams.get('author') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.message },
      { status: 400 },
    );
  }

  const { title, author } = parsed.data;
  const query = `${title} ${author}`.trim();

  try {
    const hits = await searchAudiobooks(query);
    const top = hits.find((h) => isSameBook(h, title, author));
    const result: ResolveAudiobookResult = top
      ? { asin: top.asin, title: top.title, author: top.author, coverUrl: top.coverUrl }
      : null;
    return NextResponse.json({ result });
  } catch (err) {
    return NextResponse.json(
      { error: 'resolve failed', detail: providerErrorMessage(err) },
      { status: 502 },
    );
  }
}
