import React, { useEffect, useState } from 'react';
import { Headphones, LoaderCircle, Mic, MicOff, Pause, Play, Send, Trash2, Volume2 } from 'lucide-react';
import { useAssistantVoiceMessageRecorder } from '../../hooks/useAssistantVoiceMessageRecorder';
import { requestAssistantRealtimeVoice, transcribeAssistantAudio } from '../../services/assistantAudio';
import { loadAssistantVoiceMessage, saveAssistantVoiceMessage } from '../../services/assistantVoiceMessages';
import type { VoiceMessageMetadata } from '../../services/assistantConversations';

type Scope = 'public' | 'interns_os';

function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function makeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `voice-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export const AssistantVoiceMessageComposer: React.FC<{
  scope: Scope;
  disabled?: boolean;
  canSend: boolean;
  unavailableMessage: string;
  onRecordingChange?: (recording: boolean) => void;
  onSend: (transcript: string, metadata: VoiceMessageMetadata) => Promise<unknown> | unknown;
}> = ({ scope, disabled = false, canSend, unavailableMessage, onRecordingChange, onSend }) => {
  const recorder = useAssistantVoiceMessageRecorder();
  const [previewUrl, setPreviewUrl] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  useEffect(() => {
    if (!recorder.draft) { setPreviewUrl(''); return; }
    const url = URL.createObjectURL(recorder.draft);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [recorder.draft]);

  useEffect(() => { onRecordingChange?.(recorder.isRecording); }, [onRecordingChange, recorder.isRecording]);

  const send = async () => {
    if (!recorder.draft || !canSend || isUploading) return;
    setIsUploading(true);
    setUploadError('');
    try {
      // The existing speech endpoint accepts the actual browser recording and
      // confirms receipt by returning its provider transcript.
      const transcript = await transcribeAssistantAudio(recorder.draft, scope);
      if (!transcript.trim()) throw new Error('The speech service returned an empty transcript. The recording is still available to retry.');
      const metadata: VoiceMessageMetadata = {
        id: makeId(), durationMs: recorder.durationMs, mimeType: recorder.draft.type || 'audio/webm'
      };
      await saveAssistantVoiceMessage(metadata.id, recorder.draft);
      await onSend(transcript, metadata);
      recorder.discardDraft();
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'The voice message was not sent. The recording is still available to retry.');
    } finally { setIsUploading(false); }
  };

  return <div className="assistant-voice-message-controls">
    {!recorder.isRecording && !recorder.draft && <button type="button" disabled={disabled || !recorder.supported} onClick={() => void recorder.startRecording()} aria-label="Record voice message" title={recorder.supported ? 'Record a voice message' : 'Audio recording is unavailable in this browser'} className="assistant-voice-message-launch"><Mic size={17} aria-hidden="true" /><span className="sr-only">Voice message</span></button>}
    {recorder.isRecording && <div className="assistant-voice-recording-state" role="status">
      <span className="assistant-voice-recording-dot" aria-hidden="true" />
      <span>{recorder.isPaused ? 'Recording paused' : 'Recording'} · {formatDuration(recorder.durationMs)}</span>
      <button type="button" onClick={recorder.isPaused ? recorder.resumeRecording : recorder.pauseRecording} aria-label={recorder.isPaused ? 'Resume voice recording' : 'Pause voice recording'}>{recorder.isPaused ? <Play size={15} /> : <Pause size={15} />}</button>
      <button type="button" onClick={recorder.stopRecording} aria-label="Finish voice recording"><MicOff size={15} /></button>
      <button type="button" onClick={recorder.cancelRecording} aria-label="Cancel voice recording"><Trash2 size={15} /></button>
    </div>}
    {recorder.draft && <div className="assistant-voice-message-review" aria-label="Voice message preview">
      <div className="assistant-voice-message-heading"><Volume2 size={15} aria-hidden="true" /><span>Voice message preview · {formatDuration(recorder.durationMs)}</span></div>
      {previewUrl && <audio controls preload="metadata" src={previewUrl} aria-label="Preview recorded voice message" />}
      {!canSend && <p role="status">{unavailableMessage || 'Voice message sending requires a configured speech-to-text service.'}</p>}
      {(recorder.error || uploadError) && <p role="alert">{recorder.error || uploadError}</p>}
      <div className="assistant-voice-message-actions">
        <button type="button" disabled={isUploading} onClick={recorder.discardDraft}><Trash2 size={14} />Discard</button>
        <button type="button" disabled={!canSend || disabled || isUploading} onClick={() => void send()}>{isUploading ? <LoaderCircle className="animate-spin" size={14} /> : <Send size={14} />}{isUploading ? 'Uploading and transcribing…' : 'Send voice message'}</button>
      </div>
    </div>}
    {(recorder.error || uploadError) && !recorder.draft && <span className="assistant-voice-message-error" role="alert">{recorder.error || uploadError}</span>}
  </div>;
};

export const AssistantVoiceMessagePlayer: React.FC<{ message: VoiceMessageMetadata }> = ({ message }) => {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setUrl('');
    setError('');
    void loadAssistantVoiceMessage(message.id).then(blob => {
      if (!active) return;
      if (!blob) { setError('Original audio is not available in this browser storage.'); return; }
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => { if (active) setError('Original audio could not be loaded from this device.'); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [message.id]);

  return <div className="assistant-voice-message-player">
    <span>Voice message · {formatDuration(message.durationMs)} · saved on this device</span>
    {url ? <audio controls preload="metadata" src={url} aria-label="Play sent voice message" /> : <span role="status">{error || 'Loading audio…'}</span>}
  </div>;
};

export const AssistantRealtimeVoiceControl: React.FC<{ scope: Scope; message: string; available: boolean }> = ({ scope, message, available }) => {
  const [error, setError] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const start = async () => {
    setIsChecking(true);
    setError('');
    try { await requestAssistantRealtimeVoice(scope); }
    catch (cause) { setError(cause instanceof Error ? cause.message : message); }
    finally { setIsChecking(false); }
  };
  if (!available) return <p className="assistant-realtime-voice-unavailable" role="status" title={message}>Live voice unavailable</p>;

  return <div className="assistant-realtime-voice-wrap">
    <button type="button" onClick={() => void start()} disabled={isChecking} aria-label="Start real-time voice conversation" title={message} className="assistant-realtime-voice-control">
      {isChecking ? <LoaderCircle size={16} className="animate-spin" /> : <Headphones size={16} />}
      <span>Start voice conversation</span>
    </button>
    {error && <p className="assistant-realtime-voice-error" role="status">{error}</p>}
  </div>;
};
