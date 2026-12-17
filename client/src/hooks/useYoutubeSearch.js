import { useCallback, useEffect, useRef, useState } from 'react';

import { youtubeApi } from '../api/http';
import { formatTime } from '../utils/urls';

/**
 * YouTube search inside the remote.
 *
 * Two sources, in this order:
 *   1. **A pasted link wins.** At a party someone always has the exact video
 *      open on their phone, so a YouTube URL in the field is resolved directly
 *      instead of being searched for.
 *   2. **YouTube results** for everything else, with the karaoke suffix applied
 *      server-side.
 *
 * A link that fails to resolve shows the reason honestly rather than falling
 * back to a search for the URL text, which would return nothing useful.
 */
export default function useYoutubeSearch({ enabled = true } = {}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState(null);
  const [queryUsed, setQueryUsed] = useState(null);
  const [verbatim, setVerbatim] = useState(false);

  // Guards against a slow request overwriting a newer one's results.
  const ticketRef = useRef(0);

  const run = useCallback(async (term, { raw = false } = {}) => {
    const text = String(term || '').trim();
    if (!text) {
      setResults([]);
      setError(null);
      return;
    }

    const ticket = ++ticketRef.current;
    setSearching(true);
    setError(null);

    const linkId = extractVideoIdFromUrl(text);

    try {
      if (linkId) {
        // Resolve the pasted link to its real metadata.
        const { data } = await youtubeApi.video(linkId);
        if (ticket !== ticketRef.current) return;
        setResults([{ ...data, fromLink: true }]);
        setQueryUsed(text);
        setVerbatim(true);
        return;
      }

      const body = await youtubeApi.search(text, 15, { raw });
      if (ticket !== ticketRef.current) return;
      setResults(body.data || []);
      setQueryUsed(body.meta?.query || text);
      setVerbatim(Boolean(body.meta?.verbatim));
    } catch (err) {
      if (ticket !== ticketRef.current) return;
      setResults([]);
      setError(err.message);
    } finally {
      if (ticket === ticketRef.current) setSearching(false);
    }
  }, []);

  // Debounce so a guest typing a title does not fire a scrape per keystroke.
  useEffect(() => {
    if (!enabled) return undefined;
    const text = query.trim();
    if (!text) {
      setResults([]);
      setQueryUsed(null);
      setError(null);
      return undefined;
    }
    // A pasted link is unambiguous — resolve it without waiting for the debounce.
    if (extractVideoIdFromUrl(text)) {
      run(text);
      return undefined;
    }
    const timer = setTimeout(() => run(text), 450);
    return () => clearTimeout(timer);
  }, [query, enabled, run]);

  const clear = useCallback(() => {
    setQuery('');
    setResults([]);
    setError(null);
    setQueryUsed(null);
  }, []);

  return {
    query,
    setQuery,
    results,
    searching,
    error,
    queryUsed,
    verbatim,
    run,
    clear,
    /** Shown under the field so the guest knows what was actually searched. */
    queryLabel: queryUsed ? `Results for “${queryUsed}”` : null,
    formatDuration: formatTime,
  };
}

/** Same extractor as the server, so a pasted link resolves instantly. */
function extractVideoIdFromUrl(text) {
  if (!text || text.length > 200) return null;
  if (/^[\w-]{11}$/.test(text)) return text;
  const patterns = [
    /[?&]v=([\w-]{11})/,
    /youtu\.be\/([\w-]{11})/,
    /\/embed\/([\w-]{11})/,
    /\/shorts\/([\w-]{11})/,
    /\/live\/([\w-]{11})/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) return m[1];
  }
  return null;
}
