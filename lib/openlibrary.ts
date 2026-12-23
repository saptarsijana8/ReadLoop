import 'server-only';

import { z } from 'zod';
import type { BookSearchResponse, BookSearchResult } from '@/lib/validation';

const SEARCH_TIMEOUT_MS = 5000;
const MAX_RESULTS = 8;

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ReadLoop/1.0 (book search)',
      },
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error(`Upstream responded with ${response.status}`);
    }
    return (await response.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Open Library (primary)
// ---------------------------------------------------------------------------

const openLibraryResponseSchema = z.object({
  docs: z
    .array(
      z.object({
        key: z.string().nullable().optional(),
        title: z.string().nullable().optional(),
        author_name: z.array(z.string()).nullable().optional(),
        first_publish_year: z.number().int().nullable().optional(),
        cover_i: z.number().int().nullable().optional(),
      }),
    )
    .default([]),
});

function mapOpenLibrary(payload: unknown): BookSearchResult[] {
  const parsed = openLibraryResponseSchema.safeParse(payload);
  if (!parsed.success) throw new Error('Unexpected Open Library response');

  const results: BookSearchResult[] = [];
  const seen = new Set<string>();

  for (const doc of parsed.data.docs) {
    const title = doc.title?.trim();
    if (!title) continue;
    const author =
      doc.author_name
        ?.map((name) => name.trim())
        .filter((name) => name.length > 0)
        .join(', ') || 'Unknown author';
    const dedupeKey = `${title.toLowerCase()}::${author.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      externalId: doc.key ?? null,
      title,
      author,
      year: doc.first_publish_year ?? null,
      coverUrl:
        typeof doc.cover_i === 'number'
          ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`
          : null,
      source: 'openlibrary',
    });

    if (results.length >= MAX_RESULTS) break;
  }

  return results;
}

function openLibraryUrl(query: string): string {
  const params = new URLSearchParams({
    q: query,
    limit: '12',
    fields: 'key,title,author_name,first_publish_year,cover_i',
  });
  return `https://openlibrary.org/search.json?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// Google Books (optional fallback, only when GOOGLE_BOOKS_API_KEY is set)
// ---------------------------------------------------------------------------

const googleBooksResponseSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().nullable().optional(),
        volumeInfo: z
          .object({
            title: z.string().nullable().optional(),
            authors: z.array(z.string()).nullable().optional(),
            publishedDate: z.string().nullable().optional(),
            imageLinks: z
              .object({
                thumbnail: z.string().nullable().optional(),
                smallThumbnail: z.string().nullable().optional(),
              })
              .nullable()
              .optional(),
          })
          .nullable()
          .optional(),
      }),
    )
    .nullable()
    .optional(),
});

function mapGoogleBooks(payload: unknown): BookSearchResult[] {
  const parsed = googleBooksResponseSchema.safeParse(payload);
  if (!parsed.success) throw new Error('Unexpected Google Books response');

  const results: BookSearchResult[] = [];
  const seen = new Set<string>();

  for (const item of parsed.data.items ?? []) {
    const info = item.volumeInfo;
    const title = info?.title?.trim();
    if (!title) continue;
    const author =
      info?.authors
        ?.map((name) => name.trim())
        .filter((name) => name.length > 0)
        .join(', ') || 'Unknown author';
    const dedupeKey = `${title.toLowerCase()}::${author.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const yearMatch = info?.publishedDate ? /^(\d{4})/.exec(info.publishedDate) : null;
    const rawCover = info?.imageLinks?.thumbnail ?? info?.imageLinks?.smallThumbnail ?? null;
    const coverUrl = rawCover ? rawCover.replace(/^http:\/\//i, 'https://') : null;

    results.push({
      externalId: item.id ? `google:${item.id}` : null,
      title,
      author,
      year: yearMatch ? Number(yearMatch[1]) : null,
      coverUrl,
      source: 'google',
    });

    if (results.length >= MAX_RESULTS) break;
  }

  return results;
}

function googleBooksUrl(query: string, apiKey: string): string {
  const params = new URLSearchParams({
    q: query,
    maxResults: String(MAX_RESULTS),
    printType: 'books',
    key: apiKey,
  });
  return `https://www.googleapis.com/books/v1/volumes?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * Searches Open Library (5 second timeout). If that fails, times out or finds
 * nothing and GOOGLE_BOOKS_API_KEY is configured, Google Books is tried as a
 * fallback. Never throws: upstream failures come back as unavailable: true.
 */
export async function searchBooks(query: string): Promise<BookSearchResponse> {
  let openLibraryFailed = false;

  try {
    const payload = await fetchJson(openLibraryUrl(query));
    const results = mapOpenLibrary(payload);
    if (results.length > 0) {
      return { results, unavailable: false };
    }
    // Open Library answered but had no matches: try the fallback if available.
  } catch {
    openLibraryFailed = true;
  }

  const googleApiKey = process.env.GOOGLE_BOOKS_API_KEY?.trim();
  if (googleApiKey) {
    try {
      const payload = await fetchJson(googleBooksUrl(query, googleApiKey));
      const results = mapGoogleBooks(payload);
      return { results, unavailable: false };
    } catch {
      // Fall through to the response logic below.
    }
  }

  if (openLibraryFailed) {
    return {
      results: [],
      unavailable: true,
      message: 'Book search is unavailable right now. You can still add the book manually.',
    };
  }

  // Open Library answered (with no matches), even if the fallback failed.
  return { results: [], unavailable: false };
}
