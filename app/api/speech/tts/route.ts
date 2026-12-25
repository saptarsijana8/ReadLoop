import { z } from 'zod';
import { reserveAiUsage } from '@/lib/ai-usage';
import { jsonError, jsonOk, readJsonBody, UNAUTHORIZED_MESSAGE, zodErrorResponse } from '@/lib/http';
import { lessonLanguageSchema, sarvamLanguageCode } from '@/lib/languages';
import { callSarvam, sarvamErrorResponse } from '@/lib/sarvam';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const ttsRequestSchema = z.object({
  text: z
    .string({ error: 'Text is required.' })
    .trim()
    .min(1, 'Text is required.')
    .max(2500, 'Text must be 2500 characters or fewer.'),
  language: lessonLanguageSchema.default('en'),
});

const ttsResponseSchema = z.object({
  audios: z.array(z.string().min(1)).min(1),
});

/** POST /api/speech/tts - Sarvam Bulbul v3 MP3 audio in English, Hindi or Marathi. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = ttsRequestSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const usage = await reserveAiUsage('tts', user);
  if (!usage.ok) return usage.response;

  try {
    const response = await callSarvam('text-to-speech', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: parsed.data.text,
        target_language_code: sarvamLanguageCode(parsed.data.language),
        model: 'bulbul:v3',
        speaker: 'shubh',
        output_audio_codec: 'mp3',
      }),
    });

    const payload = ttsResponseSchema.safeParse(await response.json().catch(() => null));
    if (!payload.success) {
      await usage.reservation.release();
      return jsonError(502, 'llm_failed', 'Could not generate audio. Please try again.');
    }

    return jsonOk({ audioBase64: payload.data.audios[0], contentType: 'audio/mpeg' });
  } catch (error) {
    await usage.reservation.release();
    return sarvamErrorResponse(error);
  }
}
