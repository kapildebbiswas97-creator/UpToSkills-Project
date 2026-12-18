import React from 'react';
import { Check, Mic, X } from 'lucide-react';

export interface AssistantTranscriptReviewProps {
  draft: string;
  isListening: boolean;
  isProcessing: boolean;
  onDraftChange: (value: string) => void;
  onConfirm: () => void;
  onDiscard: () => void;
  onCancelRecording: () => void;
}

export const AssistantTranscriptReview: React.FC<AssistantTranscriptReviewProps> = ({
  draft, isListening, isProcessing, onDraftChange, onConfirm, onDiscard, onCancelRecording
}) => {
  if (!draft && !isListening && !isProcessing) return null;
  return <section className="assistant-transcript-review" aria-label="Voice message review" aria-live="polite">
    {isListening && <div className="assistant-transcript-status"><Mic size={15} aria-hidden="true" /> Recording audio. Select the microphone again to finish, or cancel to discard.</div>}
    {isProcessing && <div className="assistant-transcript-status" role="status">Transcribing audio…</div>}
    {Boolean(draft) && <>
      <label htmlFor="assistant-transcript-draft">Review and edit your transcript before sending</label>
      <textarea id="assistant-transcript-draft" value={draft} onChange={event => onDraftChange(event.target.value)} rows={3} maxLength={10_000} />
      <div className="assistant-transcript-actions">
        <button type="button" onClick={onDiscard}><X size={14} aria-hidden="true" /> Discard</button>
        <button type="button" onClick={onConfirm} disabled={!draft.trim() || isProcessing}><Check size={14} aria-hidden="true" /> Send transcript</button>
      </div>
    </>}
    {isListening && <button type="button" className="assistant-transcript-cancel" onClick={onCancelRecording}>Cancel recording</button>}
  </section>;
};
