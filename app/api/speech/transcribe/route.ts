import { z } from 'zod';
import { reserveAiUsage } from '@/lib/ai-usage';
import { jsonError, jsonOk, UNAUTHORIZED_MESSAGE } from '@/lib/http';
import { callSarvam, sarvamErrorResponse } from '@/lib/sarvam';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const AUDIO_EXTENSION = /\.(wav|mp3|m4a|mp4|webm|ogg|opus|flac|aac|aiff|aif)$/i;
const transcriptSchema = z.object({ transcript: z.string() });

/** POST /api/speech/transcribe - audio only, max 2 MB, translated to English. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.startsWith('multipart/form-data')) {
    return jsonError(400, 'bad_request', 'Send an audio file as multipart/form-data.');
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError(400, 'bad_request', 'Could not read the uploaded audio.');
  }

  const file = form.get('file');
  if (!(file instanceof Blob)) {
    return jsonError(400, 'bad_request', 'Choose an audio recording to transcribe.');
  }
  if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
    return jsonError(400, 'bad_request', 'Audio must be under 2 MB. Try a shorter recording.');
  }
  const fileName = 'name' in file && typeof file.name === 'string' ? file.name : 'recording.webm';
  const isAudio =
    file.type.startsWith('audio/') || (!file.type && AUDIO_EXTENSION.test(fileName));
  if (!isAudio) {
    return jsonError(400, 'bad_request', 'Only audio files are accepted.');
  }

  const usage = await reserveAiUsage('stt', user);
  if (!usage.ok) return usage.response;

  try {
    const sarvamForm = new FormData();
    sarvamForm.append('file', file, fileName);
    sarvamForm.append('model', 'saaras:v4');
    sarvamForm.append('mode', 'translate');

    const response = await callSarvam('speech-to-text', { body: sarvamForm });
    const parsed = transcriptSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      await usage.reservation.release();
      return jsonError(502, 'llm_failed', 'Could not read the transcription. Please try again.');
    }

    const transcript = parsed.data.transcript.trim();
    if (!transcript) {
      await usage.reservation.release();
      return jsonError(400, 'bad_request', 'We could not hear any words. Please try again.');
    }
    return jsonOk({ transcript: transcript.slice(0, 300) });
  } catch (error) {
    await usage.reservation.release();
    return sarvamErrorResponse(error);
  }
}
