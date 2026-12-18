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
  const [isLoadingSpeech, setIsLoadingSpeech] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [isLiveMode, setIsLiveMode] = useState(false);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [transcriptDraft, setTranscriptDraft] = useState('');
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
  const synthesisAbortRef = useRef<AbortController | null>(null);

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
    audioRef.current = null;
    if (audio) { audio.pause(); audio.src = ''; }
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
    synthesisAbortRef.current?.abort();
    synthesisAbortRef.current = null;
    if (durationTimerRef.current !== null) { window.clearInterval(durationTimerRef.current); durationTimerRef.current = null; }
    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    mediaStreamRef.current = null;
    setIsListening(false);
    setIsProcessingAudio(false);
    releaseAudio();
    setIsSpeaking(false);
    setIsLoadingSpeech(false);
    setSpeakingMessageId(null);
    setIsPaused(false);
  }, [finishRecording, releaseAudio]);

  const speak = useCallback(async (text: string, messageId?: string): Promise<void> => {
    if (!text.trim()) return;
    synthesisAbortRef.current?.abort();
    releaseAudio();
    if (audioStatus?.synthesisConfigured) {
      const controller = new AbortController();
      synthesisAbortRef.current = controller;
      setSpeakingMessageId(messageId ?? null);
      setIsLoadingSpeech(true);
      setIsSpeaking(false);
      setIsPaused(false);
      setVoiceError('');
      try {
        const blob = await synthesizeAssistantSpeech(text.slice(0, 5_000), scope, controller.signal);
        if (controller.signal.aborted) return;
        if (!blob.size || !blob.type.startsWith('audio/')) throw new Error('The speech provider returned an empty or unsupported audio response.');
        const url = URL.createObjectURL(blob);
        audioObjectUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onplay = () => { if (audioRef.current === audio) { setIsSpeaking(true); setIsPaused(false); setVoiceError(''); } };
        audio.onpause = () => { if (audioRef.current === audio && !audio.ended) setIsPaused(true); };
        audio.onended = () => { if (audioRef.current === audio) { setIsSpeaking(false); setIsPaused(false); setSpeakingMessageId(null); releaseAudio(); } };
        audio.onerror = () => { if (audioRef.current === audio) { setIsSpeaking(false); setIsPaused(false); setSpeakingMessageId(null); setVoiceError('The speech provider returned audio that could not be played.'); releaseAudio(); } };
        await audio.play();
        if (!controller.signal.aborted && audioRef.current === audio) { setIsSpeaking(true); setIsPaused(false); }
      } catch (error) {
        if (!controller.signal.aborted) {
          setVoiceError(error instanceof Error ? error.message : 'Speech synthesis failed.');
          setIsSpeaking(false);
          setIsPaused(false);
          setSpeakingMessageId(null);
        }
      } finally {
        if (synthesisAbortRef.current === controller) synthesisAbortRef.current = null;
        if (!controller.signal.aborted || synthesisAbortRef.current === null) setIsLoadingSpeech(false);
      }
      return;
    }
    setVoiceError('Server speech synthesis is not configured. Assistant audio playback is unavailable; text chat remains available.');
    setIsSpeaking(false);
    setIsLoadingSpeech(false);
    setSpeakingMessageId(null);
  }, [audioStatus?.synthesisConfigured, releaseAudio, scope]);

  const pausePlayback = useCallback(() => {
    if (audioRef.current) audioRef.current.pause();
    else return;
    setIsPaused(true);
  }, []);

  const resumePlayback = useCallback(() => {
    if (audioRef.current) void audioRef.current.play().catch(() => setVoiceError('Audio playback could not resume.'));
    else return;
    setIsPaused(false);
  }, []);

  const startRecording = useCallback(async (handler: TranscriptHandler, live = false) => {
    if (!supported) { setVoiceError('Audio recording is unavailable in this browser. Text chat remains available.'); return; }
    if (!audioStatus?.transcriptionConfigured) { setVoiceError('Speech-to-text is unavailable. Configure a local transcription provider to record and send audio.'); return; }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') return;
    handlerRef.current = handler;
    liveRef.current = live;
    setIsLiveMode(live);
    setTranscriptDraft('');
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
          if (liveRef.current) {
            const answer = await handlerRef.current?.(transcript);
            if (answer && !controller.signal.aborted) await speak(answer);
          } else {
            setTranscriptDraft(transcript);
          }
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
  const cancelRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') discardRecordingRef.current = true;
    liveRef.current = false;
    setIsLiveMode(false);
    transcriptionAbortRef.current?.abort();
    synthesisAbortRef.current?.abort();
    synthesisAbortRef.current = null;
    finishRecording();
    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    mediaStreamRef.current = null;
    setIsListening(false);
    setIsProcessingAudio(false);
    setVoiceError('');
  }, [finishRecording]);
  const confirmTranscript = useCallback(async () => {
    const transcript = transcriptDraft.trim();
    if (!transcript || !handlerRef.current) return;
    setIsProcessingAudio(true);
    setVoiceError('');
    try {
      const answer = await handlerRef.current(transcript);
      setTranscriptDraft('');
      if (answer && audioStatus?.synthesisConfigured) await speak(answer);
    } catch (error) {
      setVoiceError(error instanceof Error ? error.message : 'The transcript could not be sent. You can edit it and retry.');
    } finally {
      setIsProcessingAudio(false);
    }
  }, [audioStatus?.synthesisConfigured, speak, transcriptDraft]);
  const discardTranscript = useCallback(() => { setTranscriptDraft(''); setVoiceError(''); }, []);

  useEffect(() => () => {
    liveRef.current = false;
    if (durationTimerRef.current !== null) window.clearInterval(durationTimerRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') discardRecordingRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    transcriptionAbortRef.current?.abort();
    if (audioObjectUrlRef.current) URL.revokeObjectURL(audioObjectUrlRef.current);
    synthesisAbortRef.current?.abort();
  }, []);

  return {
    supported, canRecordAudio, canLiveVoice, speechAvailabilityMessage, audioStatus,
    isListening, isProcessingAudio, recordingDurationMs, transcriptDraft, setTranscriptDraft, confirmTranscript, discardTranscript, cancelRecording,
    isSpeaking, isLoadingSpeech, speakingMessageId, isPaused, isLiveMode, voiceError,
    start, startRecording: (handler: TranscriptHandler) => startRecording(handler, false),
    startLive, stopRecording, speak, pausePlayback, resumePlayback, stop
  };
}
