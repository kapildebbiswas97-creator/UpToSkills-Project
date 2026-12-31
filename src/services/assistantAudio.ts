import { db } from './databaseService';
import { getApiBaseUrl } from './runtimeConfig';

export interface AssistantAudioStatus {
  transcriptionConfigured: boolean;
  synthesisConfigured: boolean;
  realtimeAvailable: boolean;
  realtimeMessage: string;
  localOnlyByDefault: boolean;
  maxAudioBytes: number;
  note: string;
}

function headers(): Record<string, string> {
  const session = db.getActiveSession();
  const values: Record<string, string> = {};
  if (session?.token && session.authMode !== 'cookie') values.Authorization = `Bearer ${session.token}`;
  return values;
}

export async function getAssistantAudioStatus(): Promise<AssistantAudioStatus> {
  const response = await fetch(`${getApiBaseUrl()}/api/ai/audio/status`, { credentials: 'include' });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.speech) throw new Error('Speech service status is unavailable.');
  return data.speech as AssistantAudioStatus;
}

export async function transcribeAssistantAudio(blob: Blob, scope: 'public' | 'interns_os', signal?: AbortSignal): Promise<string> {
  const form = new FormData();
  const extension = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : blob.type.includes('wav') ? 'wav' : 'webm';
  form.append('file', blob, `voice-message.${extension}`);
  const response = await fetch(`${getApiBaseUrl()}/api/ai/audio/transcriptions?assistant=${scope}`, {
    method: 'POST', credentials: 'include', headers: headers(), body: form, signal
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success !== true || typeof data?.text !== 'string') throw new Error(typeof data?.error === 'string' ? data.error : `Transcription returned HTTP ${response.status}.`);
  return data.text;
}

export async function synthesizeAssistantSpeech(text: string, scope: 'public' | 'interns_os', signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(`${getApiBaseUrl()}/api/ai/audio/speech?assistant=${scope}`, {
    method: 'POST', credentials: 'include', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(typeof data?.error === 'string' ? data.error : `Speech synthesis returned HTTP ${response.status}.`);
  }
  return response.blob();
}

export async function requestAssistantRealtimeVoice(scope: 'public' | 'interns_os'): Promise<void> {
  const response = await fetch(`${getApiBaseUrl()}/api/ai/audio/realtime?assistant=${scope}`, {
    method: 'POST', credentials: 'include', headers: headers()
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success !== true) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Real-time voice is unavailable (HTTP ${response.status}).`);
  }
}
