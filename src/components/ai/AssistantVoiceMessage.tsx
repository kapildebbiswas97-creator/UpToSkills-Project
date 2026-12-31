import React, { useEffect, useState } from 'react';
import {
  AudioLines,
  Headphones,
  LoaderCircle,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  RotateCcw,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import { useAssistantVoiceMessageRecorder } from '../../hooks/useAssistantVoiceMessageRecorder';
import type { VoiceLifecycleState } from '../../hooks/useAssistantVoice';
import { transcribeAssistantAudio } from '../../services/assistantAudio';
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
  serverSttAvailable?: boolean;
  unavailableMessage: string;
  onRecordingChange?: (recording: boolean) => void;
  onSend: (transcript: string, metadata: VoiceMessageMetadata) => Promise<unknown> | unknown;
}> = ({ scope, disabled = false, canSend, serverSttAvailable = false, unavailableMessage, onRecordingChange, onSend }) => {
  const recorder = useAssistantVoiceMessageRecorder({ captureBrowserTranscript: !serverSttAvailable });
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
      let transcript = '';
      if (serverSttAvailable) {
        // Server speech-to-text endpoint is configured: transcribe the recorded audio file.
        transcript = await transcribeAssistantAudio(recorder.draft, scope);
      } else {
        transcript = recorder.capturedTranscript.trim();
      }
      if (!transcript.trim()) {
        throw new Error('No speech was recognized in this recording. Edit the transcript below or record again.');
      }
      const metadata: VoiceMessageMetadata = {
        id: makeId(),
        durationMs: recorder.durationMs,
        mimeType: recorder.draft.type || 'audio/webm'
      };
      await saveAssistantVoiceMessage(metadata.id, recorder.draft);
      await onSend(transcript, metadata);
      recorder.discardDraft();
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'The voice message was not sent. The recording is still available to retry.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="assistant-voice-message-controls">
      {!recorder.isRecording && !recorder.draft && (
        <button
          type="button"
          disabled={disabled || !recorder.supported}
          onClick={() => void recorder.startRecording()}
          aria-label="Record and send a voice message"
          title={recorder.supported ? 'Record an audio voice message with an optional transcript' : 'Audio recording is unavailable in this browser'}
          className="assistant-voice-message-launch"
        >
          <AudioLines size={17} aria-hidden="true" />
          <span className="sr-only">Record and send a voice message</span>
        </button>
      )}
      {recorder.isRecording && (
        <div className="assistant-voice-recording-state" role="status">
          <span className="assistant-voice-recording-dot" aria-hidden="true" />
          <span>{recorder.isPaused ? 'Recording paused' : 'Recording'} · {formatDuration(recorder.durationMs)}</span>
          <button
            type="button"
            onClick={recorder.isPaused ? recorder.resumeRecording : recorder.pauseRecording}
            aria-label={recorder.isPaused ? 'Resume voice recording' : 'Pause voice recording'}
          >
            {recorder.isPaused ? <Play size={15} /> : <Pause size={15} />}
          </button>
          <button type="button" onClick={recorder.stopRecording} aria-label="Finish voice recording">
            <MicOff size={15} />
          </button>
          <button type="button" onClick={recorder.cancelRecording} aria-label="Cancel voice recording">
            <Trash2 size={15} />
          </button>
        </div>
      )}
      {recorder.draft && (
        <div className="assistant-voice-message-review" aria-label="Voice message preview">
          <div className="assistant-voice-message-heading">
            <Volume2 size={15} aria-hidden="true" />
            <span>Voice message preview · {formatDuration(recorder.durationMs)}</span>
          </div>
          {previewUrl && <audio controls preload="metadata" src={previewUrl} aria-label="Preview recorded voice message" />}
          {!serverSttAvailable && (
            <label className="grid gap-1 text-[11px]">
              <span>Transcript sent with your voice message</span>
              <input
                type="text"
                value={recorder.capturedTranscript}
                onChange={event => recorder.setCapturedTranscript(event.target.value)}
                placeholder="Type or edit recognized speech…"
                className="rounded-lg border border-slate-500/40 bg-transparent px-2.5 py-1.5 text-xs"
              />
            </label>
          )}
          {!canSend && <p role="status">{unavailableMessage || 'Voice message sending requires speech recognition support.'}</p>}
          {(recorder.error || uploadError) && <p role="alert">{recorder.error || uploadError}</p>}
          <div className="assistant-voice-message-actions">
            <button type="button" disabled={isUploading} onClick={recorder.discardDraft}>
              <Trash2 size={14} />Discard
            </button>
            <button type="button" disabled={!canSend || disabled || isUploading} onClick={() => void send()}>
              {isUploading ? <LoaderCircle className="animate-spin" size={14} /> : <Send size={14} />}
              {isUploading ? 'Processing…' : 'Send voice message'}
            </button>
          </div>
        </div>
      )}
      {(recorder.error || uploadError) && !recorder.draft && (
        <span className="assistant-voice-message-error" role="alert">{recorder.error || uploadError}</span>
      )}
    </div>
  );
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

  return (
    <div className="assistant-voice-message-player">
      <span>Voice message · {formatDuration(message.durationMs)} · saved on this device</span>
      {url ? <audio controls preload="metadata" src={url} aria-label="Play sent voice message" /> : <span role="status">{error || 'Loading audio…'}</span>}
    </div>
  );
};

export interface AssistantVoiceConversationControlProps {
  available: boolean;
  message: string;
  isLiveMode: boolean;
  voiceState: VoiceLifecycleState;
  voiceStateLabel: string;
  interimTranscript?: string;
  isMuted: boolean;
  isSpeaking: boolean;
  isPaused: boolean;
  onStart: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onPausePlayback: () => void;
  onResumeConversation: () => void;
  onStopSpeaking: () => void;
}

export const AssistantRealtimeVoiceControl: React.FC<AssistantVoiceConversationControlProps> = ({
  available,
  message,
  isLiveMode,
  voiceState,
  voiceStateLabel,
  interimTranscript,
  isMuted,
  isSpeaking,
  isPaused,
  onStart,
  onEnd,
  onToggleMute,
  onInterrupt,
  onPausePlayback,
  onResumeConversation,
  onStopSpeaking
}) => {
  if (!isLiveMode && !available) {
    return <p className="assistant-realtime-voice-unavailable" role="status" title={message}>Voice conversation unavailable in this browser</p>;
  }

  if (!isLiveMode) {
    return (
      <div className="assistant-realtime-voice-wrap">
        <button
          type="button"
          onClick={onStart}
          aria-label="Start continuous voice conversation"
          title="Start continuous hands-free voice conversation"
          className="assistant-realtime-voice-control"
          disabled={!available}
        >
          <Headphones size={18} aria-hidden="true" />
          <span className="sr-only">Start continuous voice conversation</span>
        </button>
      </div>
    );
  }

  const canInterrupt = voiceState === 'ai_responding' || voiceState === 'speaking';
  const showResume = voiceState === 'paused' || voiceState === 'error';

  return (
    <div className="assistant-voice-live-bar" role="region" aria-label="Active voice conversation controls">
      <div className="assistant-voice-live-status">
        <span
          className={`assistant-voice-live-dot ${voiceState === 'listening' && !isMuted ? 'is-listening' : voiceState === 'speaking' ? 'is-speaking' : voiceState === 'error' ? 'is-error' : ''}`}
          aria-hidden="true"
        />
        <span className="assistant-voice-live-label">{voiceStateLabel || 'Voice conversation active'}</span>
        {interimTranscript && <span className="assistant-voice-live-interim">“{interimTranscript}”</span>}
      </div>
      <div className="assistant-voice-live-actions">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          className={isMuted ? 'is-active-warn' : ''}
        >
          {isMuted ? <MicOff size={14} aria-hidden="true" /> : <Mic size={14} aria-hidden="true" />}
          <span>{isMuted ? 'Unmute' : 'Mute'}</span>
        </button>
        {canInterrupt && (
          <button
            type="button"
            onClick={onInterrupt}
            aria-label="Interrupt AI response and speak"
            title="Interrupt AI and speak now"
          >
            <Zap size={14} aria-hidden="true" />
            <span>Interrupt</span>
          </button>
        )}
        {isSpeaking && !isPaused && (
          <button type="button" onClick={onPausePlayback} aria-label="Pause AI speech" title="Pause AI speech">
            <Pause size={14} aria-hidden="true" />
            <span>Pause</span>
          </button>
        )}
        {isSpeaking && (
          <button type="button" onClick={onStopSpeaking} aria-label="Stop AI speech" title="Stop AI speech">
            <VolumeX size={14} aria-hidden="true" />
            <span>Stop speech</span>
          </button>
        )}
        {showResume && (
          <button
            type="button"
            onClick={onResumeConversation}
            aria-label="Resume voice conversation"
            title="Resume listening"
          >
            {voiceState === 'error' ? <RotateCcw size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            <span>Resume</span>
          </button>
        )}
        <button
          type="button"
          onClick={onEnd}
          aria-label="End voice conversation"
          title="End voice conversation"
          className="assistant-voice-live-end"
        >
          <PhoneOff size={14} aria-hidden="true" />
          <span>End</span>
        </button>
      </div>
    </div>
  );
};
