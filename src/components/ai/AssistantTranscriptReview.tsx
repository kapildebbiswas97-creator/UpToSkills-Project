import React from 'react';
import { Check, Mic, X } from 'lucide-react';
import type { VoiceLifecycleState } from '../../hooks/useAssistantVoice';

export interface AssistantTranscriptReviewProps {
  draft: string;
  interimTranscript?: string;
  voiceState?: VoiceLifecycleState;
  isListening: boolean;
  isProcessing: boolean;
  onDraftChange: (value: string) => void;
  onConfirm: () => void;
  onDiscard: () => void;
  onCancelRecording: () => void;
}

export const AssistantTranscriptReview: React.FC<AssistantTranscriptReviewProps> = ({
  draft,
  interimTranscript,
  voiceState,
  isListening,
  isProcessing,
  onDraftChange,
  onConfirm,
  onDiscard,
  onCancelRecording
}) => {
  const isRequesting = voiceState === 'requesting_permission';
  if (!draft && !isListening && !isProcessing && !isRequesting) return null;

  return (
    <section className="assistant-transcript-review" aria-label="Voice message review" aria-live="polite">
      {isRequesting && (
        <div className="assistant-transcript-status" role="status">
          <Mic size={15} aria-hidden="true" /> Requesting microphone permission…
        </div>
      )}
      {isListening && (
        <div className="assistant-transcript-status" role="status">
          <Mic size={15} className="text-red-500 animate-pulse" aria-hidden="true" />
          <span>
            {interimTranscript
              ? `Listening: “${interimTranscript}”`
              : 'Listening… Speak now, pause when finished, or click the voice button to stop.'}
          </span>
        </div>
      )}
      {isProcessing && (
        <div className="assistant-transcript-status" role="status">
          {voiceState === 'ai_responding' ? 'Generating AI response…' : 'Transcribing audio…'}
        </div>
      )}
      {Boolean(draft) && (
        <>
          <label htmlFor="assistant-transcript-draft">Review and edit your transcript before sending</label>
          <textarea
            id="assistant-transcript-draft"
            value={draft}
            onChange={event => onDraftChange(event.target.value)}
            rows={3}
            maxLength={10_000}
          />
          <div className="assistant-transcript-actions">
            <button type="button" onClick={onDiscard}>
              <X size={14} aria-hidden="true" /> Discard
            </button>
            <button type="button" onClick={onConfirm} disabled={!draft.trim() || isProcessing}>
              <Check size={14} aria-hidden="true" /> Send transcript
            </button>
          </div>
        </>
      )}
      {(isListening || isRequesting) && (
        <button type="button" className="assistant-transcript-cancel" onClick={onCancelRecording}>
          Cancel recording
        </button>
      )}
    </section>
  );
};
