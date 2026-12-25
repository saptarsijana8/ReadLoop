import { z } from 'zod';

/** Canonical lesson/content language list shared by recommendations and audio. */
export const LESSON_LANGUAGES = [
  { code: 'en', label: 'English', sarvamCode: 'en-IN' },
  { code: 'hi', label: 'Hindi', sarvamCode: 'hi-IN' },
  { code: 'mr', label: 'Marathi', sarvamCode: 'mr-IN' },
] as const;

export const lessonLanguageSchema = z.enum(
  ['en', 'hi', 'mr'],
  { error: 'Choose English, Hindi or Marathi.' },
);

export type LessonLanguage = z.infer<typeof lessonLanguageSchema>;

export function sarvamLanguageCode(language: LessonLanguage): string {
  return LESSON_LANGUAGES.find((item) => item.code === language)?.sarvamCode ?? 'en-IN';
}

export function languageLabel(language: LessonLanguage): string {
  return LESSON_LANGUAGES.find((item) => item.code === language)?.label ?? 'English';
}

export function defaultLanguageFromSarvamCode(code: string | null | undefined): LessonLanguage {
  if (code === 'hi-IN') return 'hi';
  if (code === 'mr-IN') return 'mr';
  return 'en';
}

/** Best-effort content language detection for generated lesson slides. */
export function detectContentLanguage(text: string): LessonLanguage {
  return /[\u0900-\u097F]/.test(text) ? 'hi' : 'en';
}
