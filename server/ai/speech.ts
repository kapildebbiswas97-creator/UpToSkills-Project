import type { IncomingMessage } from 'node:http';
import Busboy from 'busboy';

export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const SPEECH_TIMEOUT_MS = 60_000;

export class SpeechServiceError extends Error {
  constructor(message: string, public readonly statusCode = 503, public readonly code = 'speech_unavailable') {
    super(message);
    this.name = 'SpeechServiceError';
  }
}

export interface UploadedAudio {
  filename: string;
  mimeType: string;
  bytes: Buffer;
}

function configuredBase(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname.toLowerCase());
    if (!local && process.env.SPEECH_ALLOW_REMOTE !== 'true') return null;
    return value.trim().replace(/\/+$/, '');
  } catch { return null; }
}

export function speechServiceStatus() {
  return {
    transcriptionConfigured: Boolean(configuredBase(process.env.SPEECH_STT_BASE_URL)),
    synthesisConfigured: Boolean(configuredBase(process.env.SPEECH_TTS_BASE_URL)),
    realtimeAvailable: false,
    realtimeMessage: 'Real-time voice sessions are unavailable: this server has no configured WebRTC or bidirectional audio transport. Recorded voice messages and turn-based speech remain separate features.',
    localOnlyByDefault: process.env.SPEECH_ALLOW_REMOTE !== 'true',
    maxAudioBytes: MAX_AUDIO_BYTES,
    note: 'Audio provider credentials remain server-side. Remote endpoints require SPEECH_ALLOW_REMOTE=true.'
  };
}

export function readSingleAudioUpload(req: IncomingMessage): Promise<UploadedAudio> {
  return new Promise((resolve, reject) => {
    let upload: UploadedAudio | null = null;
    let fileCount = 0;
    let settled = false;
    const fail = (error: Error) => { if (!settled) { settled = true; reject(error); } };
    let parser: ReturnType<typeof Busboy>;
    try { parser = Busboy({ headers: req.headers, limits: { fileSize: MAX_AUDIO_BYTES, files: 1, fields: 0, parts: 1 } }); }
    catch { fail(new SpeechServiceError('A valid multipart audio upload is required.', 400, 'invalid_audio_upload')); return; }
    parser.on('file', (_field, stream, info) => {
      fileCount += 1;
      if (fileCount > 1) { stream.resume(); fail(new SpeechServiceError('Upload one audio message at a time.', 400, 'multiple_audio_files')); return; }
      const filename = (info.filename || 'voice-message').replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 120);
      const mimeType = (info.mimeType || '').toLowerCase();
      const chunks: Buffer[] = [];
      let size = 0;
      stream.on('limit', () => fail(new SpeechServiceError('Audio files are limited to 25 MB.', 413, 'audio_too_large')));
      stream.on('data', (chunk: Buffer) => { size += chunk.length; if (size <= MAX_AUDIO_BYTES) chunks.push(chunk); });
      stream.on('end', () => { if (!settled) upload = { filename, mimeType, bytes: Buffer.concat(chunks) }; });
    });
    parser.on('error', () => fail(new SpeechServiceError('The audio upload could not be read.', 400, 'invalid_audio_upload')));
    parser.on('finish', () => {
      if (settled) return;
      if (!upload || fileCount !== 1 || upload.bytes.length === 0) return fail(new SpeechServiceError('Choose a non-empty audio recording.', 400, 'empty_audio'));
      settled = true;
      resolve(upload);
    });
    req.on('aborted', () => fail(new SpeechServiceError('The audio upload was interrupted.', 400, 'audio_upload_aborted')));
    req.pipe(parser);
  });
}

function validAudioSignature(audio: UploadedAudio): boolean {
  const bytes = audio.bytes;
  const mime = audio.mimeType.split(';')[0];
  if (mime === 'audio/wav' || mime === 'audio/x-wav') return bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE';
  if (mime === 'audio/ogg' || mime === 'audio/opus') return bytes.toString('ascii', 0, 4) === 'OggS';
  if (mime === 'audio/webm' || mime === 'video/webm') return bytes.length > 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  if (mime === 'audio/mpeg' || mime === 'audio/mp3') return bytes.toString('ascii', 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  if (mime === 'audio/mp4' || mime === 'audio/x-m4a') return bytes.toString('ascii', 4, 8) === 'ftyp';
  if (mime === 'audio/flac') return bytes.toString('ascii', 0, 4) === 'fLaC';
  return false;
}

async function providerRequest(url: string, init: RequestInit): Promise<Response> {
  const signal = AbortSignal.timeout(SPEECH_TIMEOUT_MS);
  try {
    const headers = new Headers(init.headers);
    if (process.env.SPEECH_API_KEY) headers.set('Authorization', `Bearer ${process.env.SPEECH_API_KEY}`);
    const response = await fetch(url, { ...init, headers, signal });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new SpeechServiceError(`Speech provider returned HTTP ${response.status}.`, response.status >= 500 ? 502 : response.status, 'speech_provider_error');
    }
    return response;
  } catch (error) {
    if (error instanceof SpeechServiceError) throw error;
    throw new SpeechServiceError(signal.aborted ? 'Speech processing exceeded the 60-second time limit.' : 'The configured local speech provider could not be reached.', signal.aborted ? 408 : 503, signal.aborted ? 'speech_timeout' : 'speech_provider_unavailable');
  }
}

export async function transcribeAudio(audio: UploadedAudio): Promise<{ text: string; provider: 'configured-speech-service' }> {
  const base = configuredBase(process.env.SPEECH_STT_BASE_URL);
  if (!base) throw new SpeechServiceError('Speech-to-text is unavailable. Configure a local OpenAI-compatible transcription service using SPEECH_STT_BASE_URL.');
  if (!validAudioSignature(audio)) throw new SpeechServiceError('This audio format is unsupported or the file signature is invalid.', 415, 'unsupported_audio_format');
  const form = new FormData();
  const audioBytes = new Uint8Array(audio.bytes.length);
  audioBytes.set(audio.bytes);
  form.append('file', new Blob([audioBytes], { type: audio.mimeType }), audio.filename);
  form.append('model', process.env.SPEECH_STT_MODEL || 'whisper-1');
  const response = await providerRequest(`${base}/audio/transcriptions`, { method: 'POST', body: form });
  const data: any = await response.json().catch(() => null);
  if (typeof data?.text !== 'string' || !data.text.trim()) throw new SpeechServiceError('The transcription service returned no recognized speech.', 422, 'empty_transcription');
  return { text: data.text.trim().slice(0, 10_000), provider: 'configured-speech-service' };
}

export async function synthesizeSpeech(text: string): Promise<{ bytes: Buffer; mimeType: string }> {
  const base = configuredBase(process.env.SPEECH_TTS_BASE_URL);
  if (!base) throw new SpeechServiceError('Speech synthesis is unavailable. Configure a local OpenAI-compatible TTS service using SPEECH_TTS_BASE_URL.');
  if (typeof text !== 'string' || !text.trim() || text.length > 5_000) throw new SpeechServiceError('Text to speak must contain 1 to 5000 characters.', 400, 'invalid_speech_text');
  const response = await providerRequest(`${base}/audio/speech`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: process.env.SPEECH_TTS_MODEL || 'tts-1', voice: process.env.SPEECH_TTS_VOICE || 'alloy', input: text.trim(), response_format: 'mp3' })
  });
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > 10 * 1024 * 1024) throw new SpeechServiceError('The generated audio exceeded the 10 MB response limit.', 502, 'audio_response_too_large');
  if (!response.body) throw new SpeechServiceError('The speech synthesis service returned no audio.', 502, 'empty_audio_response');
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 10 * 1024 * 1024) { await reader.cancel(); throw new SpeechServiceError('The generated audio exceeded the 10 MB response limit.', 502, 'audio_response_too_large'); }
    chunks.push(Buffer.from(value));
  }
  const mimeType = response.headers.get('content-type')?.split(';')[0].trim() || 'audio/mpeg';
  if (!mimeType.startsWith('audio/')) throw new SpeechServiceError('The speech synthesis service returned a non-audio response.', 502, 'invalid_audio_response');
  return { bytes: Buffer.concat(chunks), mimeType };
}
