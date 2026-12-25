/** Browser-only audio helpers for speech recording and WAV fallback conversion. */

export function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/mp4;codecs=mp4a.40.2',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

/**
 * Converts a recorded blob (WebM/MP4 or anything the browser can decode) into
 * a 16 kHz mono 16-bit PCM WAV file. Used as a fallback if Sarvam rejects the
 * recorded container.
 */
export async function convertBlobToWav(blob: Blob): Promise<Blob> {
  const AudioContextCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) throw new Error('Audio conversion is not supported in this browser.');

  const context = new AudioContextCtor({ sampleRate: 16000 });
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const channels = buffer.numberOfChannels;
    const samples = buffer.length;
    const pcm = new Int16Array(samples);

    for (let i = 0; i < samples; i += 1) {
      let mixed = 0;
      for (let channel = 0; channel < channels; channel += 1) {
        mixed += buffer.getChannelData(channel)[i] ?? 0;
      }
      const value = Math.max(-1, Math.min(1, mixed / channels));
      pcm[i] = value < 0 ? Math.round(value * 0x8000) : Math.round(value * 0x7fff);
    }

    const wav = new ArrayBuffer(44 + pcm.byteLength);
    const view = new DataView(wav);
    const writeText = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeText(0, 'RIFF');
    view.setUint32(4, 36 + pcm.byteLength, true);
    writeText(8, 'WAVE');
    writeText(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true); // 16000 * 1 * 2 bytes
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeText(36, 'data');
    view.setUint32(40, pcm.byteLength, true);
    new Int16Array(wav, 44, samples).set(pcm);

    return new Blob([wav], { type: 'audio/wav' });
  } finally {
    await context.close().catch(() => undefined);
  }
}
