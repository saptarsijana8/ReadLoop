'use client';

import * as React from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { detectContentLanguage, type LessonLanguage } from '@/lib/languages';
import { playTts, stopPlayback } from '@/lib/playback';

interface ListenButtonProps {
  text: string;
  label: string;
  /** Defaults to script detection (English or Hindi) when omitted. */
  language?: LessonLanguage;
  className?: string;
}

/** Plays TTS only on tap, cached for the browser session, stopped on unmount. */
export function ListenButton({ text, label, language, className }: ListenButtonProps) {
  const resolvedLanguage = language ?? detectContentLanguage(text);
  const key = `${resolvedLanguage}:${text.slice(0, 2500)}`;
  const [state, setState] = React.useState<'idle' | 'loading' | 'playing'>('idle');

  React.useEffect(() => () => stopPlayback(key), [key]);

  async function handleClick() {
    if (state === 'loading') return;
    if (state === 'playing') {
      stopPlayback(key);
      setState('idle');
      return;
    }
    setState('loading');
    try {
      await playTts({
        key,
        text: text.slice(0, 2500),
        language: resolvedLanguage,
        onEnded: () => setState('idle'),
      });
      setState('playing');
    } catch (error) {
      setState('idle');
      toast.error(error instanceof Error ? error.message : 'Could not play audio. Please try again.');
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={className}
      aria-label={state === 'playing' ? `Stop listening to ${label}` : `Listen to ${label}`}
      aria-pressed={state === 'playing'}
      aria-busy={state === 'loading'}
      onClick={() => void handleClick()}
    >
      {state === 'loading' ? (
        <Loader2 className="animate-spin" aria-hidden="true" />
      ) : state === 'playing' ? (
        <Square aria-hidden="true" />
      ) : (
        <Volume2 aria-hidden="true" />
      )}
      {state === 'loading' ? 'Preparing...' : state === 'playing' ? 'Stop' : 'Listen'}
    </Button>
  );
}
