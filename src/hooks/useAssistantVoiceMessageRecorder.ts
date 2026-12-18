import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_RECORDING_MS = 180_000;
const MAX_RECORDING_BYTES = 25 * 1024 * 1024;

export function useAssistantVoiceMessageRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [durationMs, setDurationMs] = useState(0);
  const [draft, setDraft] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef(0);
  const pausedMsRef = useRef(0);
  const pauseStartedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const discardRef = useRef(false);
  const supported = typeof window !== 'undefined' && 'mediaDevices' in navigator && 'MediaRecorder' in window;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }, []);

  const startRecording = useCallback(async () => {
    if (!supported) { setError('Audio recording is unavailable in this browser. Use text chat instead.'); return; }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') return;
    setError('');
    setDraft(null);
    setDurationMs(0);
    setIsPaused(false);
    pausedMsRef.current = 0;
    pauseStartedAtRef.current = 0;
    discardRef.current = false;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (cause) {
      const errorName = cause instanceof Error ? cause.name : '';
      setError(errorName === 'NotAllowedError' || errorName === 'SecurityError'
        ? 'Microphone permission was denied. Allow microphone access in browser settings.'
        : errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError'
          ? 'No microphone was found. Connect an audio input and try again.'
          : 'The microphone could not start. Check the device and browser permissions.');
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
    chunksRef.current = [];
    startedAtRef.current = Date.now();
    recorder.ondataavailable = event => {
      if (!event.data.size) return;
      chunksRef.current.push(event.data);
      const bytes = chunksRef.current.reduce((sum, chunk) => sum + (chunk instanceof Blob ? chunk.size : 0), 0);
      if (bytes > MAX_RECORDING_BYTES) {
        discardRef.current = true;
        setError('Voice messages are limited to 25 MB. The recording was discarded.');
        stopRecording();
      }
    };
    recorder.onerror = () => setError('The microphone recording failed. Try again or use text chat.');
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      chunksRef.current = [];
      recorderRef.current = null;
      stopTracks();
      clearTimer();
      setIsRecording(false);
      setIsPaused(false);
      if (discardRef.current) { discardRef.current = false; return; }
      if (!blob.size) { setError('No audio was recorded. Please try again.'); return; }
      const activePause = pauseStartedAtRef.current ? Date.now() - pauseStartedAtRef.current : 0;
      setDurationMs(Math.min(MAX_RECORDING_MS, Math.max(0, Date.now() - startedAtRef.current - pausedMsRef.current - activePause)));
      setDraft(blob);
    };

    recorder.start(400);
    setIsRecording(true);
    timerRef.current = window.setInterval(() => {
      const currentPause = pauseStartedAtRef.current ? Date.now() - pauseStartedAtRef.current : 0;
      const elapsed = Date.now() - startedAtRef.current - pausedMsRef.current - currentPause;
      setDurationMs(Math.min(MAX_RECORDING_MS, elapsed));
      if (elapsed >= MAX_RECORDING_MS) stopRecording();
    }, 200);
  }, [clearTimer, stopRecording, stopTracks, supported]);

  const pauseRecording = useCallback(() => {
    if (recorderRef.current?.state !== 'recording') return;
    recorderRef.current.pause();
    pauseStartedAtRef.current = Date.now();
    setIsPaused(true);
  }, []);

  const resumeRecording = useCallback(() => {
    if (recorderRef.current?.state !== 'paused') return;
    if (pauseStartedAtRef.current) pausedMsRef.current += Date.now() - pauseStartedAtRef.current;
    pauseStartedAtRef.current = 0;
    recorderRef.current.resume();
    setIsPaused(false);
  }, []);

  const cancelRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      discardRef.current = true;
      stopRecording();
    }
    clearTimer();
    stopTracks();
    setIsRecording(false);
    setIsPaused(false);
    setDraft(null);
    setDurationMs(0);
    setError('');
  }, [clearTimer, stopRecording, stopTracks]);

  const discardDraft = useCallback(() => { setDraft(null); setDurationMs(0); setError(''); }, []);
  const clearError = useCallback(() => setError(''), []);

  useEffect(() => () => {
    clearTimer();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    stopTracks();
  }, [clearTimer, stopTracks]);

  return { supported, isRecording, isPaused, durationMs, draft, error, clearError, startRecording, pauseRecording, resumeRecording, stopRecording, cancelRecording, discardDraft };
}
