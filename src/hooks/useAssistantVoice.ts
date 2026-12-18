import { useCallback, useEffect, useRef, useState } from 'react';
import { getAssistantAudioStatus, synthesizeAssistantSpeech, transcribeAssistantAudio, type AssistantAudioStatus } from '../services/assistantAudio';

type AssistantScope = 'public' | 'interns_os';
type TranscriptHandler = (transcript: string) => Promise<string | void>;
const MAX_RECORDING_MS = 180_000;
const MAX_RECORDING_BYTES = 25 * 1024 * 1024;

export function useAssistantVoice(scope: AssistantScope = 'public') {
  const [isListening, setIsListening] = useState(false);
  const [isProcessingAudio, setIsProcessingAudio] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLiveMode, setIsLiveMode] = useState(false);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [voiceError, setVoiceError] = useState('');
  const [audioStatus, setAudioStatus] = useState<AssistantAudioStatus | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const recordStartedAtRef = useRef(0);
  const durationTimerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const liveRef = useRef(false);
  const discardRecordingRef = useRef(false);
  const handlerRef = useRef<TranscriptHandler | null>(null);
  const startRecordingRef = useRef<((live: boolean) => void) | null>(null);
  const transcriptionAbortRef = useRef<AbortController | null>(null);

  const supported = typeof window !== 'undefined' && 'mediaDevices' in navigator && 'MediaRecorder' in window;
  const canRecordAudio = supported && audioStatus?.transcriptionConfigured === true;
  const canLiveVoice = canRecordAudio && audioStatus?.synthesisConfigured === true;
  const speechAvailabilityMessage = !supported
    ? 'Audio recording is unavailable in this browser. Text chat remains available.'
    : audioStatus && !audioStatus.transcriptionConfigured
      ? 'Audio transcription is not configured. Set SPEECH_STT_BASE_URL to a local OpenAI-compatible speech service.'
      : audioStatus && !audioStatus.synthesisConfigured
        ? 'Recorded audio can be transcribed, but live spoken replies need SPEECH_TTS_BASE_URL.'
        : '';

  useEffect(() => {
    let active = true;
    void getAssistantAudioStatus().then(status => { if (active) setAudioStatus(status); }).catch(() => {
      if (active) setVoiceError('The audio service status could not be loaded. Text chat remains available.');
    });
    return () => { active = false; };
  }, []);

  const releaseAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) { audio.pause(); audio.src = ''; audioRef.current = null; }
    if (audioObjectUrlRef.current) { URL.revokeObjectURL(audioObjectUrlRef.current); audioObjectUrlRef.current = null; }
  }, []);

  const finishRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }, []);

  const stop = useCallback(() => {
    liveRef.current = false;
    setIsLiveMode(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') discardRecordingRef.current = true;
    finishRecording();
    transcriptionAbortRef.current?.abort();
    transcriptionAbortRef.current = null;
    if (durationTimerRef.current !== null) { window.clearInterval(durationTimerRef.current); durationTimerRef.current = null; }
    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    mediaStreamRef.current = null;
    setIsListening(false);
    setIsProcessingAudio(false);
    releaseAudio();
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
    setIsPaused(false);
  }, [finishRecording, releaseAudio]);

  const speak = useCallback(async (text: string): Promise<void> => {
    if (!text.trim()) return;
    releaseAudio();
    if (audioStatus?.synthesisConfigured) {
      try {
        const blob = await synthesizeAssistantSpeech(text.slice(0, 5_000), scope);
        const url = URL.createObjectURL(blob);
        audioObjectUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onplay = () => { setIsSpeaking(true); setIsPaused(false); setVoiceError(''); };
        audio.onpause = () => setIsPaused(true);
        audio.onended = () => { setIsSpeaking(false); setIsPaused(false); releaseAudio(); };
        audio.onerror = () => { setIsSpeaking(false); setVoiceError('The speech provider returned audio that could not be played.'); releaseAudio(); };
        await audio.play();
        return;
      } catch (error) {
        setVoiceError(error instanceof Error ? error.message : 'Speech synthesis failed.');
        setIsSpeaking(false);
        return;
      }
    }
    if (!('speechSynthesis' in window)) { setVoiceError('Speech synthesis is unavailable. Text chat remains available.'); return; }
    setVoiceError('Server speech synthesis is not configured; using browser speech output.');
    await new Promise<void>(resolve => {
      const utterance = new SpeechSynthesisUtterance(text.slice(0, 5_000));
      utterance.onstart = () => { setIsSpeaking(true); setIsPaused(false); };
      utterance.onend = () => { setIsSpeaking(false); setIsPaused(false); resolve(); };
      utterance.onerror = () => { setIsSpeaking(false); setIsPaused(false); resolve(); };
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    });
  }, [audioStatus?.synthesisConfigured, releaseAudio, scope]);

  const pausePlayback = useCallback(() => {
    if (audioRef.current) audioRef.current.pause();
    else window.speechSynthesis?.pause();
    setIsPaused(true);
  }, []);

  const resumePlayback = useCallback(() => {
    if (audioRef.current) void audioRef.current.play().catch(() => setVoiceError('Audio playback could not resume.'));
    else window.speechSynthesis?.resume();
    setIsPaused(false);
  }, []);

  const startRecording = useCallback(async (handler: TranscriptHandler, live = false) => {
    if (!supported) { setVoiceError('Audio recording is unavailable in this browser. Text chat remains available.'); return; }
    if (!audioStatus?.transcriptionConfigured) { setVoiceError('Speech-to-text is unavailable. Configure a local transcription provider to record and send audio.'); return; }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') return;
    handlerRef.current = handler;
    liveRef.current = live;
    setIsLiveMode(live);
    setVoiceError('');
    setRecordingDurationMs(0);
    let media: MediaStream;
    try { media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (error) {
      setVoiceError(error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')
        ? 'Microphone permission was denied. Allow microphone access in browser settings.'
        : 'The microphone could not start. Check that an audio input is connected.');
      liveRef.current = false;
      setIsLiveMode(false);
      return;
    }
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
    let recorder: MediaRecorder;
    try { recorder = new MediaRecorder(media, mimeType ? { mimeType } : undefined); }
    catch {
      media.getTracks().forEach(track => track.stop());
      setVoiceError('This browser cannot encode a supported audio recording.');
      return;
    }
    mediaStreamRef.current = media;
    recorderRef.current = recorder;
    audioChunksRef.current = [];
    recordStartedAtRef.current = Date.now();
    recorder.ondataavailable = event => {
      if (!event.data.size) return;
      audioChunksRef.current.push(event.data);
      const bytes = audioChunksRef.current.reduce((total, chunk) => total + (chunk instanceof Blob ? chunk.size : 0), 0);
      if (bytes > MAX_RECORDING_BYTES) { setVoiceError('Audio recordings are limited to 25 MB.'); finishRecording(); }
    };
    recorder.onerror = () => setVoiceError('Audio recording failed. Try again or use text chat.');
    recorder.onstop = () => {
      const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      audioChunksRef.current = [];
      recorderRef.current = null;
      media.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
      if (durationTimerRef.current !== null) { window.clearInterval(durationTimerRef.current); durationTimerRef.current = null; }
      setIsListening(false);
      if (discardRecordingRef.current) { discardRecordingRef.current = false; return; }
      if (!blob.size) { setVoiceError('No audio was recorded. Try again.'); return; }
      setIsProcessingAudio(true);
      const controller = new AbortController();
      transcriptionAbortRef.current = controller;
      void (async () => {
        try {
          const transcript = await transcribeAssistantAudio(blob, scope, controller.signal);
          if (controller.signal.aborted) return;
          setVoiceError('');
          const answer = await handlerRef.current?.(transcript);
          if (answer && !controller.signal.aborted) await speak(answer);
        } catch (error) {
          if (!controller.signal.aborted) setVoiceError(error instanceof Error ? error.message : 'Audio transcription failed.');
        } finally {
          if (transcriptionAbortRef.current === controller) transcriptionAbortRef.current = null;
          setIsProcessingAudio(false);
          if (liveRef.current) window.setTimeout(() => startRecordingRef.current?.(true), 350);
        }
      })();
    };
    recorder.start(500);
    setIsListening(true);
    durationTimerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - recordStartedAtRef.current;
      setRecordingDurationMs(elapsed);
      if (elapsed >= MAX_RECORDING_MS) finishRecording();
    }, 250);
  }, [audioStatus?.transcriptionConfigured, finishRecording, scope, speak, supported]);

  startRecordingRef.current = live => {
    const handler = handlerRef.current;
    if (handler && liveRef.current) void startRecording(handler, live);
  };

  const start = useCallback((handler: TranscriptHandler) => startRecording(handler, false), [startRecording]);
  const startLive = useCallback((handler: TranscriptHandler) => startRecording(handler, true), [startRecording]);
  const stopRecording = useCallback(() => finishRecording(), [finishRecording]);

  useEffect(() => () => {
    liveRef.current = false;
    if (durationTimerRef.current !== null) window.clearInterval(durationTimerRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') discardRecordingRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    transcriptionAbortRef.current?.abort();
    if (audioObjectUrlRef.current) URL.revokeObjectURL(audioObjectUrlRef.current);
    window.speechSynthesis?.cancel();
  }, []);

  return {
    supported, canRecordAudio, canLiveVoice, speechAvailabilityMessage, audioStatus,
    isListening, isProcessingAudio, recordingDurationMs, isSpeaking, isPaused, isLiveMode, voiceError,
    start, startRecording: (handler: TranscriptHandler) => startRecording(handler, false),
    startLive, stopRecording, speak, pausePlayback, resumePlayback, stop
  };
}
