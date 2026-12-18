import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAssistantAudioStatus, requestAssistantRealtimeVoice, synthesizeAssistantSpeech, transcribeAssistantAudio } from './assistantAudio';

afterEach(() => vi.unstubAllGlobals());

describe('assistant audio client (mocked fetch unit tests)', () => {
  it('reads truthful server transcription and synthesis availability', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, speech: { transcriptionConfigured: false, synthesisConfigured: true, realtimeAvailable: false, realtimeMessage: 'Not configured', localOnlyByDefault: true, maxAudioBytes: 100, note: 'Local only' } }), { status: 200 })));
    await expect(getAssistantAudioStatus()).resolves.toMatchObject({ transcriptionConfigured: false, synthesisConfigured: true, localOnlyByDefault: true });
  });

  it('reports the real-time voice configuration boundary returned by the server', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: false, code: 'realtime_voice_unavailable', error: 'No bidirectional transport is configured.' }), { status: 501 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(requestAssistantRealtimeVoice('public')).rejects.toThrow('No bidirectional transport is configured.');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('sends recorded audio and returns only the provider transcription', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.method).toBe('POST');
      expect(init?.body).toBeInstanceOf(FormData);
      expect((init?.body as FormData).get('file')).toBeInstanceOf(File);
      expect(_url).toContain('/api/ai/audio/transcriptions?assistant=public');
      return new Response(JSON.stringify({ success: true, text: 'recognized words', provider: 'configured-speech-service' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(transcribeAssistantAudio(new Blob(['audio bytes'], { type: 'audio/webm' }), 'public')).resolves.toBe('recognized words');
  });

  it('returns audio playback bytes from the configured server route', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(_url).toContain('/api/ai/audio/speech?assistant=interns_os');
      expect(JSON.parse(String(init?.body))).toEqual({ text: 'A response.' });
      return new Response(new Blob(['mp3-bytes'], { type: 'audio/mpeg' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const audio = await synthesizeAssistantSpeech('A response.', 'interns_os');
    expect(audio.type).toBe('audio/mpeg');
    expect(await audio.text()).toBe('mp3-bytes');
  });
});
