import type { LessonLanguage } from '@/lib/languages';

/** In-memory (session-scoped) cache of generated MP3 audio, keyed by language + text. */
const ttsCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 30;

let activeAudio: HTMLAudioElement | null = null;
let activeKey: string | null = null;
let activeUrl: string | null = null;

export function stopPlayback(key?: string): void {
  if (key && activeKey !== key) return;
  activeAudio?.pause();
  activeAudio = null;
  activeKey = null;
  if (activeUrl) {
    URL.revokeObjectURL(activeUrl);
    activeUrl = null;
  }
}

/** Fetches only on tap (or reuses the session cache) and plays once. Never autoplays. */
export async function playTts(options: {
  key: string;
  text: string;
  language: LessonLanguage;
  onEnded: () => void;
}): Promise<void> {
  stopPlayback();

  let base64 = ttsCache.get(options.key);
  if (!base64) {
    let response: Response;
    try {
      response = await fetch('/api/speech/tts', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: options.text, language: options.language }),
      });
    } catch {
      throw new Error('Network error. Check your connection and try again.');
    }
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      throw new Error(payload?.error?.message ?? 'Could not generate audio. Please try again.');
    }
    const payload = (await response.json().catch(() => null)) as { audioBase64?: string } | null;
    if (!payload?.audioBase64) {
      throw new Error('Could not generate audio. Please try again.');
    }
    base64 = payload.audioBase64;
    if (ttsCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = ttsCache.keys().next().value;
      if (oldest) ttsCache.delete(oldest);
    }
    ttsCache.set(options.key, base64);
  }

  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  const audio = new Audio(url);
  activeAudio = audio;
  activeKey = options.key;
  activeUrl = url;
  audio.onended = () => {
    stopPlayback(options.key);
    options.onEnded();
  };
  audio.onerror = () => {
    stopPlayback(options.key);
    options.onEnded();
  };
  try {
    await audio.play();
  } catch (error) {
    stopPlayback(options.key);
    throw error;
  }
}
