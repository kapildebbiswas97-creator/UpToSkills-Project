import { afterEach, describe, expect, it, vi } from 'vitest';
import { speechServiceStatus, SpeechServiceError, synthesizeSpeech, transcribeAudio } from './speech';

afterEach(() => vi.unstubAllEnvs());

describe('server speech service boundary', () => {
  it('reports unavailable providers honestly with no configured endpoints', () => {
    vi.stubEnv('SPEECH_STT_BASE_URL', '');
    vi.stubEnv('SPEECH_TTS_BASE_URL', '');
    expect(speechServiceStatus()).toMatchObject({ transcriptionConfigured: false, synthesisConfigured: false, localOnlyByDefault: true });
  });

  it('rejects remote services unless explicitly enabled', async () => {
    vi.stubEnv('SPEECH_STT_BASE_URL', 'https://speech.example.test/v1');
    vi.stubEnv('SPEECH_ALLOW_REMOTE', 'false');
    expect(speechServiceStatus().transcriptionConfigured).toBe(false);
    await expect(synthesizeSpeech('hello')).rejects.toBeInstanceOf(SpeechServiceError);
  });

  it('does not forward invalid audio signatures to a provider', async () => {
    vi.stubEnv('SPEECH_STT_BASE_URL', 'http://127.0.0.1:9001/v1');
    const invalidAudio = { filename: 'voice.wav', mimeType: 'audio/wav', bytes: Buffer.from('not wav') };
    await expect(transcribeAudio(invalidAudio)).rejects.toMatchObject({ code: 'unsupported_audio_format', statusCode: 415 });
  });
});
