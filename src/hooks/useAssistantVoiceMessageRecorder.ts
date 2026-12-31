import { useCallback, useEffect, useRef, useState } from 'react';
import { getSpeechRecognitionConstructor } from './useAssistantVoice';

const MAX_RECORDING_MS = 180_000;
const MAX_RECORDING_BYTES = 25 * 1024 * 1024;

export interface AssistantVoiceMessageRecorderOptions {
  /**
   * When false (for example when server-side speech-to-text is configured),
   * the browser SpeechRecognition listener is not started in parallel with the
   * MediaRecorder, avoiding a second microphone consumer.
   */
  captureBrowserTranscript?: boolean;
}

export function useAssistantVoiceMessageRecorder(options: AssistantVoiceMessageRecorderOptions = {}) {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [durationMs, setDurationMs] = useState(0);
  const [draft, setDraft] = useState<Blob | null>(null);
  const [capturedTranscript, setCapturedTranscript] = useState('');
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<ReturnType<NonNullable<ReturnType<typeof getSpeechRecognitionConstructor>>['prototype']['constructor']> | null>(null);
  const transcriptRef = useRef('');
  const startedAtRef = useRef(0);
  const pausedMsRef = useRef(0);
  const pauseStartedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const startingRef = useRef(false);
  const startTokenRef = useRef(0);
  const discardRecordersRef = useRef<WeakSet<MediaRecorder>>(new WeakSet());
  const captureBrowserTranscriptRef = useRef(options.captureBrowserTranscript !== false);
  captureBrowserTranscriptRef.current = options.captureBrowserTranscript !== false;
  const supported = typeof window !== 'undefined'
    && typeof navigator !== 'undefined'
    && typeof navigator.mediaDevices?.getUserMedia === 'function'
    && typeof window.MediaRecorder !== 'undefined';

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  }, []);

  const stopBrowserRecognition = useCallback(() => {
    const rec = recognitionRef.current as { stop?: () => void; abort?: () => void; onresult?: unknown; onerror?: unknown; onend?: unknown } | null;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try { rec.stop?.(); } catch { /* Ignore */ }
    }
  }, []);

  const stopRecording = useCallback(() => {
    stopBrowserRecognition();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { /* Ignore inactive recorder */ }
    }
  }, [stopBrowserRecognition]);

  const startParallelRecognition = useCallback(() => {
    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) return;
    try {
      stopBrowserRecognition();
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';
      rec.onresult = event => {
        if (!mountedRef.current) return;
        let finalStr = '';
        let interimStr = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const r = event.results[i];
          const text = r[0]?.transcript ?? '';
          if (r.isFinal) finalStr += `${text} `;
          else interimStr += `${text} `;
        }
        const combined = `${finalStr} ${interimStr}`.trim();
        if (combined) {
          transcriptRef.current = combined;
          setCapturedTranscript(combined);
        }
      };
      rec.onerror = () => {
        // Non-fatal: server STT or manual note fallback handles empty browser capture.
      };
      rec.onend = () => {
        if (recognitionRef.current === rec) recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      recognitionRef.current = null;
    }
  }, [stopBrowserRecognition]);

  const startRecording = useCallback(async () => {
    if (!supported) { setError('Audio recording is unavailable in this browser. Use text chat instead.'); return; }
    if (startingRef.current) return;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') return;
    const token = ++startTokenRef.current;
    startingRef.current = true;
    setError('');
    setDraft(null);
    setCapturedTranscript('');
    transcriptRef.current = '';
    setDurationMs(0);
    setIsPaused(false);
    pausedMsRef.current = 0;
    pauseStartedAtRef.current = 0;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (cause) {
      if (token === startTokenRef.current) startingRef.current = false;
      if (token !== startTokenRef.current || !mountedRef.current) return;
      const errorName = cause instanceof Error ? cause.name : '';
      setError(errorName === 'NotAllowedError' || errorName === 'SecurityError'
        ? 'Microphone permission was denied. Allow microphone access in browser settings.'
        : errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError'
          ? 'No microphone was found. Connect an audio input and try again.'
          : errorName === 'NotReadableError' || errorName === 'TrackStartError'
            ? 'The microphone is busy in another application. Close other audio apps and try again.'
            : 'The microphone could not start. Check the device and browser permissions.');
      return;
    }
    if (token === startTokenRef.current) startingRef.current = false;
    // Component unmounted, recording was cancelled, or a newer request started
    // while waiting for permission: release the microphone immediately.
    if (!mountedRef.current || token !== startTokenRef.current) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }

    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
      .find(type => MediaRecorder.isTypeSupported(type));
    let recorder: MediaRecorder;
    try { recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined); }
    catch {
      stream.getTracks().forEach(track => track.stop());
      setError('This browser cannot encode an audio format supported by the assistant.');
      return;
    }

    streamRef.current = stream;
    recorderRef.current = recorder;
    // Per-recorder chunk buffer so late events from an earlier recorder can
    // never be appended to or flush a newer recording.
    let chunks: BlobPart[] = [];
    startedAtRef.current = Date.now();
    recorder.ondataavailable = event => {
      if (recorderRef.current !== recorder || !event.data.size) return;
      chunks.push(event.data);
      const bytes = chunks.reduce((sum, chunk) => sum + (chunk instanceof Blob ? chunk.size : 0), 0);
      if (bytes > MAX_RECORDING_BYTES) {
        discardRecordersRef.current.add(recorder);
        setError('Voice messages are limited to 25 MB. The recording was discarded.');
        stopRecording();
      }
    };
    recorder.onerror = () => {
      if (recorderRef.current !== recorder) return;
      if (mountedRef.current) setError('The microphone recording failed. Try again or use text chat.');
    };
    recorder.onstop = () => {
      const isCurrent = recorderRef.current === recorder;
      const wasDiscarded = discardRecordersRef.current.has(recorder);
      discardRecordersRef.current.delete(recorder);
      if (isCurrent) {
        recorderRef.current = null;
        stopBrowserRecognition();
        stopTracks();
        clearTimer();
        if (mountedRef.current) {
          setIsRecording(false);
          setIsPaused(false);
        }
      }
      if (wasDiscarded || !isCurrent) {
        chunks = [];
        return;
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      chunks = [];
      if (!mountedRef.current) return;
      if (!blob.size) { setError('No audio was recorded. Please try again.'); return; }
      const activePause = pauseStartedAtRef.current ? Date.now() - pauseStartedAtRef.current : 0;
      setDurationMs(Math.min(MAX_RECORDING_MS, Math.max(0, Date.now() - startedAtRef.current - pausedMsRef.current - activePause)));
      setCapturedTranscript(transcriptRef.current.trim());
      setDraft(blob);
    };

    recorder.start(400);
    setIsRecording(true);
    if (captureBrowserTranscriptRef.current) startParallelRecognition();
    timerRef.current = window.setInterval(() => {
      const currentPause = pauseStartedAtRef.current ? Date.now() - pauseStartedAtRef.current : 0;
      const elapsed = Date.now() - startedAtRef.current - pausedMsRef.current - currentPause;
      setDurationMs(Math.min(MAX_RECORDING_MS, elapsed));
      if (elapsed >= MAX_RECORDING_MS) stopRecording();
    }, 200);
  }, [clearTimer, startParallelRecognition, stopBrowserRecognition, stopRecording, stopTracks, supported]);

  const pauseRecording = useCallback(() => {
    if (recorderRef.current?.state !== 'recording') return;
    stopBrowserRecognition();
    recorderRef.current.pause();
    pauseStartedAtRef.current = Date.now();
    setIsPaused(true);
  }, [stopBrowserRecognition]);

  const resumeRecording = useCallback(() => {
    if (recorderRef.current?.state !== 'paused') return;
    if (pauseStartedAtRef.current) pausedMsRef.current += Date.now() - pauseStartedAtRef.current;
    pauseStartedAtRef.current = 0;
    recorderRef.current.resume();
    if (captureBrowserTranscriptRef.current) startParallelRecognition();
    setIsPaused(false);
  }, [startParallelRecognition]);

  const cancelRecording = useCallback(() => {
    startTokenRef.current += 1;
    startingRef.current = false;
    stopBrowserRecognition();
    const recorder = recorderRef.current;
    if (recorder) {
      discardRecordersRef.current.add(recorder);
      if (recorder.state !== 'inactive') {
        try { recorder.stop(); } catch { /* Ignore inactive recorder */ }
      }
    }
    clearTimer();
    stopTracks();
    setIsRecording(false);
    setIsPaused(false);
    setDraft(null);
    setCapturedTranscript('');
    transcriptRef.current = '';
    setDurationMs(0);
    setError('');
  }, [clearTimer, stopBrowserRecognition, stopTracks]);

  const discardDraft = useCallback(() => {
    setDraft(null);
    setCapturedTranscript('');
    transcriptRef.current = '';
    setDurationMs(0);
    setError('');
  }, []);
  const clearError = useCallback(() => setError(''), []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      startTokenRef.current += 1;
      startingRef.current = false;
      clearTimer();
      stopBrowserRecognition();
      const recorder = recorderRef.current;
      if (recorder) {
        discardRecordersRef.current.add(recorder);
        if (recorder.state !== 'inactive') {
          try { recorder.stop(); } catch { /* Ignore inactive recorder */ }
        }
      }
      stopTracks();
    };
  }, [clearTimer, stopBrowserRecognition, stopTracks]);

  return {
    supported,
    isRecording,
    isPaused,
    durationMs,
    draft,
    capturedTranscript,
    setCapturedTranscript,
    error,
    clearError,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    cancelRecording,
    discardDraft
  };
}
