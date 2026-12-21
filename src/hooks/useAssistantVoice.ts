import { useCallback, useEffect, useRef, useState } from 'react';
import { getAssistantAudioStatus, synthesizeAssistantSpeech, transcribeAssistantAudio, type AssistantAudioStatus } from '../services/assistantAudio';

type AssistantScope = 'public' | 'interns_os';
type TranscriptHandler = (transcript: string) => Promise<string | void>;

export type VoiceLifecycleState =
  | 'idle'
  | 'requesting_permission'
  | 'listening'
  | 'processing'
  | 'ai_responding'
  | 'speaking'
  | 'paused'
  | 'error';

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionResultList {
  length: number;
  [index: number]: BrowserSpeechRecognitionResult;
}

interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: BrowserSpeechRecognitionResultList;
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  error: string;
  message?: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  onresult: ((this: BrowserSpeechRecognition, ev: BrowserSpeechRecognitionEvent) => unknown) | null;
  onerror: ((this: BrowserSpeechRecognition, ev: BrowserSpeechRecognitionErrorEvent) => unknown) | null;
  onend: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

const MAX_RECORDING_MS = 180_000;
const MAX_RECORDING_BYTES = 25 * 1024 * 1024;
const SILENCE_COMMIT_MS = 1_450;
const IDLE_NO_SPEECH_MS = 12_000;
const MAX_CONSECUTIVE_EMPTY_LIVE_TURNS = 3;

export function getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function prepareTextForSpeech(rawText: string): string {
  return rawText
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~>#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechChunks(text: string, maxLen = 220): string[] {
  const cleaned = prepareTextForSpeech(text).slice(0, 5_000);
  if (!cleaned) return [];
  const sentences = cleaned.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [cleaned];
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    if (current && current.length + 1 + trimmed.length > maxLen) {
      chunks.push(current);
      current = trimmed;
    } else if (trimmed.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = trimmed.split(/\s+/);
      let part = '';
      for (const word of words) {
        if (part && part.length + 1 + word.length > maxLen) {
          chunks.push(part);
          part = word;
        } else {
          part = part ? `${part} ${word}` : word;
        }
      }
      if (part) current = part;
    } else {
      current = current ? `${current} ${trimmed}` : trimmed;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function mapMicrophoneError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return 'Microphone permission was denied. Allow microphone access in browser settings and try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was detected. Connect an audio input device and try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The microphone is busy in another application. Close other audio apps and try again.';
  }
  if (name === 'AbortError') {
    return 'Microphone initialization was interrupted. Please try again.';
  }
  return 'The microphone could not start. Check device connection and browser permissions.';
}

export function getVoiceStateLabel(state: VoiceLifecycleState, isMuted: boolean): string {
  if (state === 'listening' && isMuted) return 'Muted';
  switch (state) {
    case 'requesting_permission':
      return 'Requesting mic…';
    case 'listening':
      return 'Listening';
    case 'processing':
      return 'Processing…';
    case 'ai_responding':
      return 'AI responding…';
    case 'speaking':
      return 'Speaking';
    case 'paused':
      return isMuted ? 'Muted' : 'Paused';
    case 'error':
      return 'Voice error';
    default:
      return '';
  }
}

export function useAssistantVoice(
  scope: AssistantScope = 'public',
  options?: { onInterruptAI?: () => void }
) {
  const [voiceState, setVoiceState] = useState<VoiceLifecycleState>('idle');
  const [isListening, setIsListening] = useState(false);
  const [isProcessingAudio, setIsProcessingAudio] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoadingSpeech, setIsLoadingSpeech] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [isLiveMode, setIsLiveMode] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [audioStatus, setAudioStatus] = useState<AssistantAudioStatus | null>(null);

  const mountedRef = useRef(true);
  const sessionEpochRef = useRef(0);
  const voiceStateRef = useRef<VoiceLifecycleState>('idle');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const speechRecognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const discardRecordersRef = useRef<WeakSet<MediaRecorder>>(new WeakSet());
  const isSpeakingRef = useRef(false);
  const isLoadingSpeechRef = useRef(false);
  const recordStartedAtRef = useRef(0);
  const durationTimerRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const idleNoSpeechTimerRef = useRef<number | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const speechPlaybackTokenRef = useRef(0);
  const speechPlaybackResolveRef = useRef<((completed: boolean) => void) | null>(null);
  const liveRef = useRef(false);
  const mutedRef = useRef(false);
  const inFlightTurnRef = useRef(false);
  const emptyLiveTurnsRef = useRef(0);
  const handlerRef = useRef<TranscriptHandler | null>(null);
  const onInterruptAIRef = useRef<(() => void) | undefined>(options?.onInterruptAI);
  onInterruptAIRef.current = options?.onInterruptAI;
  const startTurnCaptureRef = useRef<((epoch: number) => void) | null>(null);
  const transcriptionAbortRef = useRef<AbortController | null>(null);
  const synthesisAbortRef = useRef<AbortController | null>(null);

  const setSafeVoiceState = useCallback((next: VoiceLifecycleState) => {
    voiceStateRef.current = next;
    if (mountedRef.current) setVoiceState(next);
  }, []);

  const hasMediaDevices = typeof navigator !== 'undefined' && 'mediaDevices' in navigator && typeof navigator.mediaDevices?.getUserMedia === 'function';
  const hasMediaRecorder = typeof window !== 'undefined' && hasMediaDevices && 'MediaRecorder' in window;
  const browserSttAvailable = Boolean(getSpeechRecognitionConstructor());
  const browserTtsAvailable = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

  const serverSttAvailable = audioStatus?.transcriptionConfigured === true;
  const serverTtsAvailable = audioStatus?.synthesisConfigured === true;

  const supported = hasMediaRecorder || browserSttAvailable;
  const canRecordAudio = serverSttAvailable ? hasMediaRecorder : browserSttAvailable;
  const canRecordVoiceMessage = hasMediaRecorder && (serverSttAvailable || browserSttAvailable);
  const canSpeak = serverTtsAvailable || browserTtsAvailable;
  const canLiveVoice = canRecordAudio && canSpeak;

  const speechAvailabilityMessage = !supported
    ? 'Voice input is unavailable in this browser. Text chat remains available.'
    : !canRecordAudio
      ? 'Speech recognition is unavailable in this browser. Configure SPEECH_STT_BASE_URL or use Chrome/Edge for browser voice input.'
      : !canSpeak
        ? 'Voice input is available, but spoken audio output is unavailable in this browser.'
        : '';

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    isLoadingSpeechRef.current = isLoadingSpeech;
  }, [isLoadingSpeech]);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    void getAssistantAudioStatus()
      .then(status => {
        if (active && mountedRef.current) setAudioStatus(status);
      })
      .catch(() => {
        // Browser Web Speech fallback remains available when the server status endpoint is offline.
      });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, []);

  const clearTimers = useCallback(() => {
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (idleNoSpeechTimerRef.current !== null) {
      window.clearTimeout(idleNoSpeechTimerRef.current);
      idleNoSpeechTimerRef.current = null;
    }
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const closeAudioContext = useCallback(() => {
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
  }, []);

  const stopMediaTracks = useCallback(() => {
    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    mediaStreamRef.current = null;
    closeAudioContext();
  }, [closeAudioContext]);

  const abortBrowserRecognition = useCallback(() => {
    const recognition = speechRecognitionRef.current;
    speechRecognitionRef.current = null;
    if (recognition) {
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try { recognition.abort(); } catch { /* Ignore already-stopped recognition */ }
    }
  }, []);

  const finishRecorder = useCallback((discard = false) => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    // Track discards per recorder instance (not via shared mutable flags) so an
    // asynchronous `stop` event from an old recorder can never corrupt or tear
    // down a newly started capture.
    if (discard) discardRecordersRef.current.add(recorder);
    if (recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { /* Ignore inactive recorder */ }
    }
  }, []);

  const releaseAudio = useCallback(() => {
    speechPlaybackTokenRef.current += 1;
    const resolvePending = speechPlaybackResolveRef.current;
    speechPlaybackResolveRef.current = null;
    if (resolvePending) resolvePending(false);

    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) {
      audio.onplay = null;
      audio.onpause = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.src = '';
    }
    if (audioObjectUrlRef.current) {
      URL.revokeObjectURL(audioObjectUrlRef.current);
      audioObjectUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* Ignore synthesis cancel errors */ }
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    synthesisAbortRef.current?.abort();
    synthesisAbortRef.current = null;
    releaseAudio();
    if (mountedRef.current) {
      setIsSpeaking(false);
      setIsLoadingSpeech(false);
      setSpeakingMessageId(null);
      setIsPaused(false);
      if (liveRef.current) {
        setSafeVoiceState('paused');
      } else if (voiceStateRef.current === 'speaking' || voiceStateRef.current === 'paused') {
        setSafeVoiceState('idle');
      }
    }
  }, [releaseAudio, setSafeVoiceState]);

  const stop = useCallback(() => {
    sessionEpochRef.current += 1;
    liveRef.current = false;
    mutedRef.current = false;
    inFlightTurnRef.current = false;
    emptyLiveTurnsRef.current = 0;

    clearTimers();
    abortBrowserRecognition();
    finishRecorder(true);
    transcriptionAbortRef.current?.abort();
    transcriptionAbortRef.current = null;
    synthesisAbortRef.current?.abort();
    synthesisAbortRef.current = null;
    stopMediaTracks();
    releaseAudio();

    if (mountedRef.current) {
      setIsLiveMode(false);
      setIsMuted(false);
      setIsListening(false);
      setIsProcessingAudio(false);
      setIsSpeaking(false);
      setIsLoadingSpeech(false);
      setSpeakingMessageId(null);
      setIsPaused(false);
      setInterimTranscript('');
      setRecordingDurationMs(0);
      setSafeVoiceState('idle');
    }
  }, [abortBrowserRecognition, clearTimers, finishRecorder, releaseAudio, setSafeVoiceState, stopMediaTracks]);

  const speak = useCallback(async (text: string, messageId?: string, expectedEpoch?: number): Promise<boolean> => {
    const cleanText = prepareTextForSpeech(text);
    if (!cleanText) return true;
    if (typeof expectedEpoch === 'number' && expectedEpoch !== sessionEpochRef.current) return false;

    synthesisAbortRef.current?.abort();
    releaseAudio();

    if (serverTtsAvailable) {
      const controller = new AbortController();
      synthesisAbortRef.current = controller;
      if (mountedRef.current) {
        setSpeakingMessageId(messageId ?? null);
        setIsLoadingSpeech(true);
        setIsSpeaking(false);
        setIsPaused(false);
        setVoiceError('');
      }

      try {
        const blob = await synthesizeAssistantSpeech(cleanText.slice(0, 5_000), scope, controller.signal);
        if (controller.signal.aborted || (typeof expectedEpoch === 'number' && expectedEpoch !== sessionEpochRef.current)) {
          return false;
        }
        if (!blob.size || !blob.type.startsWith('audio/')) {
          throw new Error('The speech provider returned an empty or unsupported audio response.');
        }

        const url = URL.createObjectURL(blob);
        audioObjectUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;

        return await new Promise<boolean>(resolve => {
          speechPlaybackResolveRef.current = resolve;
          let settled = false;
          const finish = (completed: boolean) => {
            if (settled) return;
            settled = true;
            if (speechPlaybackResolveRef.current === resolve) {
              speechPlaybackResolveRef.current = null;
            }
            if (audioRef.current === audio) {
              audioRef.current = null;
            }
            if (audioObjectUrlRef.current === url) {
              URL.revokeObjectURL(url);
              audioObjectUrlRef.current = null;
            }
            if (mountedRef.current) {
              setIsSpeaking(false);
              setIsLoadingSpeech(false);
              setIsPaused(false);
              setSpeakingMessageId(null);
              if (completed) {
                if (voiceStateRef.current === 'speaking' || voiceStateRef.current === 'paused') {
                  setSafeVoiceState(
                    liveRef.current
                      ? (typeof expectedEpoch === 'number' ? 'idle' : 'paused')
                      : 'idle'
                  );
                }
              } else if (voiceStateRef.current === 'speaking' || voiceStateRef.current === 'paused') {
                setSafeVoiceState(liveRef.current ? 'paused' : 'idle');
              }
            }
            resolve(completed);
          };

          audio.onplay = () => {
            if (audioRef.current !== audio || !mountedRef.current) return;
            setIsLoadingSpeech(false);
            setIsSpeaking(true);
            setIsPaused(false);
            setVoiceError('');
            setSafeVoiceState('speaking');
          };
          audio.onpause = () => {
            if (audioRef.current === audio && !audio.ended && mountedRef.current) {
              setIsPaused(true);
              setSafeVoiceState('paused');
            }
          };
          audio.onended = () => finish(true);
          audio.onerror = () => {
            if (mountedRef.current) {
              setVoiceError('The speech provider returned audio that could not be played.');
              setSafeVoiceState('error');
            }
            finish(false);
          };

          void audio.play().catch(err => {
            if (!controller.signal.aborted && mountedRef.current) {
              setVoiceError(err instanceof Error ? err.message : 'Audio playback was blocked by the browser.');
              setSafeVoiceState('error');
            }
            finish(false);
          });
        });
      } catch (error) {
        if (!controller.signal.aborted && mountedRef.current) {
          setVoiceError(error instanceof Error ? error.message : 'Speech synthesis failed.');
          setIsSpeaking(false);
          setIsPaused(false);
          setSpeakingMessageId(null);
          setSafeVoiceState('error');
        }
        return false;
      } finally {
        // Only the still-active synthesis request may clear loading state. A
        // superseded request resolving after a newer `speak()` call must not
        // hide the new request's loading indicator.
        if (synthesisAbortRef.current === controller) {
          synthesisAbortRef.current = null;
          if (mountedRef.current) setIsLoadingSpeech(false);
        }
      }
    }

    if (browserTtsAvailable) {
      const chunks = splitSpeechChunks(text);
      if (chunks.length === 0) return true;
      const playbackToken = ++speechPlaybackTokenRef.current;

      if (mountedRef.current) {
        setSpeakingMessageId(messageId ?? null);
        setIsLoadingSpeech(false);
        setIsSpeaking(true);
        setIsPaused(false);
        setVoiceError('');
        setSafeVoiceState('speaking');
      }

      return await new Promise<boolean>(resolve => {
        speechPlaybackResolveRef.current = resolve;

        const cleanup = (completed: boolean) => {
          if (speechPlaybackResolveRef.current === resolve) {
            speechPlaybackResolveRef.current = null;
          }
          if (playbackToken === speechPlaybackTokenRef.current && mountedRef.current) {
            setIsSpeaking(false);
            setIsLoadingSpeech(false);
            setIsPaused(false);
            setSpeakingMessageId(null);
            if (completed) {
              if (voiceStateRef.current === 'speaking' || voiceStateRef.current === 'paused') {
                setSafeVoiceState(
                  liveRef.current
                    ? (typeof expectedEpoch === 'number' ? 'idle' : 'paused')
                    : 'idle'
                );
              }
            } else if (voiceStateRef.current === 'speaking' || voiceStateRef.current === 'paused') {
              setSafeVoiceState(liveRef.current ? 'paused' : 'idle');
            }
          }
          resolve(completed);
        };

        let chunkIdx = 0;
        const speakNextChunk = () => {
          if (
            playbackToken !== speechPlaybackTokenRef.current ||
            !mountedRef.current ||
            (typeof expectedEpoch === 'number' && expectedEpoch !== sessionEpochRef.current)
          ) {
            cleanup(false);
            return;
          }
          if (chunkIdx >= chunks.length) {
            cleanup(true);
            return;
          }

          const utterance = new SpeechSynthesisUtterance(chunks[chunkIdx]);
          utterance.rate = 1;
          utterance.pitch = 1;
          utterance.onstart = () => {
            if (playbackToken === speechPlaybackTokenRef.current && mountedRef.current) {
              setIsSpeaking(true);
              setIsPaused(false);
              setSafeVoiceState('speaking');
            }
          };
          utterance.onpause = () => {
            if (playbackToken === speechPlaybackTokenRef.current && mountedRef.current) {
              setIsPaused(true);
              setSafeVoiceState('paused');
            }
          };
          utterance.onresume = () => {
            if (playbackToken === speechPlaybackTokenRef.current && mountedRef.current) {
              setIsPaused(false);
              setSafeVoiceState('speaking');
            }
          };
          utterance.onend = () => {
            if (playbackToken !== speechPlaybackTokenRef.current) return;
            chunkIdx += 1;
            speakNextChunk();
          };
          utterance.onerror = event => {
            if (playbackToken !== speechPlaybackTokenRef.current) {
              cleanup(false);
              return;
            }
            const errCode = (event as SpeechSynthesisErrorEvent).error;
            if (errCode === 'canceled' || errCode === 'interrupted') {
              cleanup(false);
              return;
            }
            if (mountedRef.current) {
              setVoiceError('Browser speech playback failed. Text chat remains available.');
              setSafeVoiceState('error');
            }
            cleanup(false);
          };

          try {
            window.speechSynthesis.speak(utterance);
          } catch {
            if (mountedRef.current) {
              setVoiceError('Browser speech playback could not start.');
              setSafeVoiceState('error');
            }
            cleanup(false);
          }
        };

        speakNextChunk();
      });
    }

    if (mountedRef.current) {
      setVoiceError('Audio playback is unavailable in this browser; text chat remains available.');
      setIsSpeaking(false);
      setIsLoadingSpeech(false);
      setSpeakingMessageId(null);
      setSafeVoiceState('error');
    }
    return false;
  }, [browserTtsAvailable, releaseAudio, scope, serverTtsAvailable, setSafeVoiceState]);

  const pausePlayback = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      setIsPaused(true);
      setSafeVoiceState('paused');
      return;
    }
    if (browserTtsAvailable && typeof window !== 'undefined' && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      setIsPaused(true);
      setSafeVoiceState('paused');
    }
  }, [browserTtsAvailable, setSafeVoiceState]);

  const resumePlayback = useCallback(() => {
    if (audioRef.current) {
      void audioRef.current.play()
        .then(() => {
          if (mountedRef.current) {
            setIsPaused(false);
            setSafeVoiceState('speaking');
          }
        })
        .catch(() => {
          if (mountedRef.current) {
            setVoiceError('Audio playback could not resume.');
            setSafeVoiceState('error');
          }
        });
      return;
    }
    if (browserTtsAvailable && typeof window !== 'undefined' && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
      setSafeVoiceState('speaking');
    }
  }, [browserTtsAvailable, setSafeVoiceState]);

  const verifyMicrophoneAccess = useCallback(async (epoch: number): Promise<MediaStream | null> => {
    if (!hasMediaDevices) return null;
    setSafeVoiceState('requesting_permission');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'OverconstrainedError') {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } else {
        throw error;
      }
    }

    if (epoch !== sessionEpochRef.current || !mountedRef.current) {
      stream.getTracks().forEach(track => track.stop());
      return null;
    }

    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach(track => track.stop());
      throw new DOMException('No audio input tracks available.', 'NotFoundError');
    }

    return stream;
  }, [hasMediaDevices, setSafeVoiceState]);

  const processRecognizedTurn = useCallback(async (transcript: string, epoch: number) => {
    const clean = transcript.trim();
    if (!clean) {
      if (liveRef.current && epoch === sessionEpochRef.current) {
        emptyLiveTurnsRef.current += 1;
        if (emptyLiveTurnsRef.current >= MAX_CONSECUTIVE_EMPTY_LIVE_TURNS) {
          setSafeVoiceState('paused');
          setVoiceError('No speech was detected. Click Resume conversation when you are ready to speak.');
          return;
        }
        resumeTimerRef.current = window.setTimeout(() => {
          if (liveRef.current && !mutedRef.current && epoch === sessionEpochRef.current) {
            startTurnCaptureRef.current?.(epoch);
          }
        }, 350);
      } else if (mountedRef.current) {
        setVoiceError('No speech was detected. Tap the microphone and speak clearly.');
        setSafeVoiceState('error');
      }
      return;
    }

    emptyLiveTurnsRef.current = 0;

    if (!liveRef.current) {
      if (mountedRef.current) {
        setTranscriptDraft(clean);
        setInterimTranscript('');
        setIsProcessingAudio(false);
        setVoiceError('');
        setSafeVoiceState('idle');
      }
      return;
    }

    if (inFlightTurnRef.current || epoch !== sessionEpochRef.current) return;
    inFlightTurnRef.current = true;

    if (mountedRef.current) {
      setIsProcessingAudio(true);
      setInterimTranscript('');
      setVoiceError('');
      setSafeVoiceState('ai_responding');
    }

    try {
      const answer = await handlerRef.current?.(clean);
      if (epoch !== sessionEpochRef.current || !mountedRef.current) return;

      setIsProcessingAudio(false);

      if (typeof answer === 'string' && answer.trim() && canSpeak) {
        const spokenCompleted = await speak(answer, undefined, epoch);
        if (epoch !== sessionEpochRef.current || !mountedRef.current) return;

        if (spokenCompleted && liveRef.current && !mutedRef.current && voiceStateRef.current !== 'paused' && voiceStateRef.current !== 'error') {
          resumeTimerRef.current = window.setTimeout(() => {
            if (liveRef.current && !mutedRef.current && epoch === sessionEpochRef.current) {
              startTurnCaptureRef.current?.(epoch);
            }
          }, 300);
        } else if (liveRef.current && voiceStateRef.current !== 'error' && voiceStateRef.current !== 'paused') {
          setSafeVoiceState('paused');
        }
      } else if (liveRef.current && !mutedRef.current && voiceStateRef.current !== 'paused') {
        resumeTimerRef.current = window.setTimeout(() => {
          if (liveRef.current && !mutedRef.current && epoch === sessionEpochRef.current) {
            startTurnCaptureRef.current?.(epoch);
          }
        }, 300);
      } else if (mountedRef.current) {
        setSafeVoiceState('idle');
      }
    } catch (error) {
      if (epoch === sessionEpochRef.current && mountedRef.current) {
        setIsProcessingAudio(false);
        setVoiceError(error instanceof Error ? error.message : 'The AI assistant could not respond to your voice message.');
        setSafeVoiceState('error');
      }
    } finally {
      // Only the turn that still owns the current session epoch may release the
      // in-flight guard; a superseded turn must not allow a duplicate submission.
      if (epoch === sessionEpochRef.current) {
        inFlightTurnRef.current = false;
      }
    }
  }, [canSpeak, setSafeVoiceState, speak]);

  const startTurnCapture = useCallback(async (epoch: number) => {
    if (epoch !== sessionEpochRef.current || !mountedRef.current) return;
    if (liveRef.current && mutedRef.current) {
      setIsListening(false);
      setSafeVoiceState('paused');
      return;
    }

    clearTimers();
    abortBrowserRecognition();
    finishRecorder(true);
    stopMediaTracks();
    releaseAudio();

    if (mountedRef.current) {
      setVoiceError('');
      setInterimTranscript('');
      setRecordingDurationMs(0);
    }

    // Server STT path (MediaRecorder + optional AudioContext VAD)
    if (serverSttAvailable) {
      if (!hasMediaRecorder) {
        setVoiceError('Audio recording is unavailable in this browser. Text chat remains available.');
        setSafeVoiceState('error');
        return;
      }

      let media: MediaStream | null = null;
      try {
        media = await verifyMicrophoneAccess(epoch);
      } catch (error) {
        if (epoch === sessionEpochRef.current && mountedRef.current) {
          setVoiceError(mapMicrophoneError(error));
          liveRef.current = false;
          setIsLiveMode(false);
          setSafeVoiceState('error');
        }
        return;
      }

      if (!media || epoch !== sessionEpochRef.current || !mountedRef.current) {
        media?.getTracks().forEach(track => track.stop());
        return;
      }

      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
      } catch {
        media.getTracks().forEach(track => track.stop());
        setVoiceError('This browser cannot encode a supported audio recording.');
        liveRef.current = false;
        setIsLiveMode(false);
        setSafeVoiceState('error');
        return;
      }

      mediaStreamRef.current = media;
      recorderRef.current = recorder;
      // Each recorder owns its audio chunks so a late event from a stopped
      // recorder can never mix into or flush the next recording.
      let chunks: BlobPart[] = [];
      recordStartedAtRef.current = Date.now();

      recorder.ondataavailable = event => {
        if (recorderRef.current !== recorder || !event.data.size) return;
        chunks.push(event.data);
        const bytes = chunks.reduce((total, chunk) => total + (chunk instanceof Blob ? chunk.size : 0), 0);
        if (bytes > MAX_RECORDING_BYTES) {
          if (mountedRef.current) setVoiceError('Audio recordings are limited to 25 MB.');
          finishRecorder(false);
        }
      };

      recorder.onerror = () => {
        if (recorderRef.current !== recorder) return;
        if (epoch === sessionEpochRef.current && mountedRef.current) {
          setVoiceError('Audio recording failed. Try again or use text chat.');
          setSafeVoiceState('error');
        }
      };

      recorder.onstop = () => {
        const isCurrent = recorderRef.current === recorder;
        const wasDiscarded = discardRecordersRef.current.has(recorder);
        discardRecordersRef.current.delete(recorder);
        if (isCurrent) {
          recorderRef.current = null;
          stopMediaTracks();
          clearTimers();
          if (mountedRef.current) setIsListening(false);
        }
        // Stale or intentionally discarded recorders must never touch the
        // active capture's stream, timers, state, or transcription pipeline.
        if (wasDiscarded || !isCurrent || epoch !== sessionEpochRef.current) {
          chunks = [];
          return;
        }
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        chunks = [];
        if (!blob.size) {
          void processRecognizedTurn('', epoch);
          return;
        }

        if (mountedRef.current) {
          setIsProcessingAudio(true);
          setSafeVoiceState('processing');
        }
        const controller = new AbortController();
        transcriptionAbortRef.current = controller;
        void (async () => {
          try {
            const transcript = await transcribeAssistantAudio(blob, scope, controller.signal);
            if (controller.signal.aborted || epoch !== sessionEpochRef.current) return;
            await processRecognizedTurn(transcript, epoch);
          } catch (error) {
            if (!controller.signal.aborted && epoch === sessionEpochRef.current && mountedRef.current) {
              setIsProcessingAudio(false);
              setVoiceError(error instanceof Error ? error.message : 'Audio transcription failed.');
              setSafeVoiceState('error');
            }
          } finally {
            if (transcriptionAbortRef.current === controller) transcriptionAbortRef.current = null;
          }
        })();
      };

      recorder.start(400);
      setIsListening(true);
      setSafeVoiceState('listening');

      // Real-time silence detection in live conversation mode via Web Audio API
      if (liveRef.current && typeof AudioContext !== 'undefined') {
        try {
          const ctx = new AudioContext();
          audioContextRef.current = ctx;
          const source = ctx.createMediaStreamSource(media);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          source.connect(analyser);
          const samples = new Uint8Array(analyser.fftSize);
          let heardSpeech = false;
          let lastSpeechAt = Date.now();
          const listenStartedAt = Date.now();

          vadTimerRef.current = window.setInterval(() => {
            if (epoch !== sessionEpochRef.current || recorder.state !== 'recording') return;
            analyser.getByteTimeDomainData(samples);
            let sumSq = 0;
            for (let i = 0; i < samples.length; i += 1) {
              const norm = (samples[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / samples.length);
            const now = Date.now();
            if (rms > 0.03) {
              heardSpeech = true;
              lastSpeechAt = now;
            } else if (heardSpeech && now - lastSpeechAt >= SILENCE_COMMIT_MS) {
              finishRecorder(false);
            } else if (!heardSpeech && now - listenStartedAt >= IDLE_NO_SPEECH_MS) {
              finishRecorder(false);
            }
          }, 120);
        } catch {
          // VAD is optional; user can still stop turn manually if AudioContext is restricted.
        }
      }

      durationTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - recordStartedAtRef.current;
        setRecordingDurationMs(elapsed);
        if (elapsed >= MAX_RECORDING_MS) finishRecorder(false);
      }, 250);
      return;
    }

    // Browser Web Speech Recognition path
    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setVoiceError('Speech recognition is unavailable in this browser. Use text chat or configure a speech service.');
      liveRef.current = false;
      setIsLiveMode(false);
      setSafeVoiceState('error');
      return;
    }

    // Verify mic permission and release probe stream immediately so SpeechRecognition has exclusive device access
    if (hasMediaDevices) {
      try {
        const probeStream = await verifyMicrophoneAccess(epoch);
        probeStream?.getTracks().forEach(track => track.stop());
      } catch (error) {
        if (epoch === sessionEpochRef.current && mountedRef.current) {
          setVoiceError(mapMicrophoneError(error));
          liveRef.current = false;
          setIsLiveMode(false);
          setSafeVoiceState('error');
        }
        return;
      }
    }

    if (epoch !== sessionEpochRef.current || !mountedRef.current) return;
    if (liveRef.current && mutedRef.current) {
      setSafeVoiceState('paused');
      return;
    }

    const recognition = new RecognitionCtor();
    speechRecognitionRef.current = recognition;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';

    let turnSettled = false;
    let finalText = '';
    let latestInterim = '';

    const finalizeTurn = (skipCapture = false) => {
      if (turnSettled) return;
      turnSettled = true;
      clearTimers();
      if (speechRecognitionRef.current === recognition) {
        speechRecognitionRef.current = null;
      }
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try { recognition.stop(); } catch { /* Ignore */ }
      if (mountedRef.current) {
        setIsListening(false);
        setRecordingDurationMs(0);
      }
      if (skipCapture || epoch !== sessionEpochRef.current) return;
      const combined = `${finalText} ${latestInterim}`.trim();
      void processRecognizedTurn(combined, epoch);
    };

    recognition.onstart = () => {
      if (epoch !== sessionEpochRef.current || !mountedRef.current) {
        try { recognition.abort(); } catch { /* Ignore */ }
        return;
      }
      recordStartedAtRef.current = Date.now();
      setIsListening(true);
      setSafeVoiceState('listening');
      durationTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - recordStartedAtRef.current;
        if (mountedRef.current) setRecordingDurationMs(elapsed);
        if (elapsed >= MAX_RECORDING_MS) finalizeTurn(false);
      }, 250);
      idleNoSpeechTimerRef.current = window.setTimeout(() => {
        if (!turnSettled && !finalText && !latestInterim) {
          finalizeTurn(false);
        }
      }, IDLE_NO_SPEECH_MS);
    };

    recognition.onresult = event => {
      if (turnSettled || epoch !== sessionEpochRef.current) return;
      let builtFinal = '';
      let builtInterim = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = result[0]?.transcript ?? '';
        if (result.isFinal) builtFinal += `${piece} `;
        else builtInterim += `${piece} `;
      }
      finalText = builtFinal.trim();
      latestInterim = builtInterim.trim();
      const preview = `${finalText} ${latestInterim}`.trim();
      if (mountedRef.current) setInterimTranscript(preview);

      if (preview) {
        if (idleNoSpeechTimerRef.current !== null) {
          window.clearTimeout(idleNoSpeechTimerRef.current);
          idleNoSpeechTimerRef.current = null;
        }
        if (silenceTimerRef.current !== null) {
          window.clearTimeout(silenceTimerRef.current);
        }
        silenceTimerRef.current = window.setTimeout(() => {
          finalizeTurn(false);
        }, liveRef.current ? SILENCE_COMMIT_MS : 2_200);
      }
    };

    recognition.onerror = event => {
      if (turnSettled || epoch !== sessionEpochRef.current) return;
      const errCode = event.error;
      if (errCode === 'aborted') {
        finalizeTurn(true);
        return;
      }
      if (errCode === 'no-speech') {
        finalizeTurn(false);
        return;
      }
      turnSettled = true;
      clearTimers();
      if (speechRecognitionRef.current === recognition) speechRecognitionRef.current = null;
      if (mountedRef.current) {
        setIsListening(false);
        setInterimTranscript('');
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          liveRef.current = false;
          setIsLiveMode(false);
          setVoiceError('Microphone permission was denied. Allow microphone access in browser settings.');
        } else if (errCode === 'audio-capture') {
          liveRef.current = false;
          setIsLiveMode(false);
          setVoiceError('Microphone audio capture failed. Check your microphone connection.');
        } else if (errCode === 'network') {
          setVoiceError('Speech recognition network connection was interrupted. Please try again.');
        } else {
          setVoiceError('Speech recognition could not complete. Try again or use text chat.');
        }
        setSafeVoiceState('error');
      }
    };

    recognition.onend = () => {
      if (!turnSettled && epoch === sessionEpochRef.current) {
        finalizeTurn(false);
      }
    };

    try {
      recognition.start();
    } catch (error) {
      if (speechRecognitionRef.current === recognition) speechRecognitionRef.current = null;
      if (mountedRef.current) {
        setIsListening(false);
        liveRef.current = false;
        setIsLiveMode(false);
        setVoiceError(error instanceof Error ? error.message : 'Speech recognition could not start.');
        setSafeVoiceState('error');
      }
    }
  }, [
    abortBrowserRecognition,
    clearTimers,
    finishRecorder,
    hasMediaDevices,
    hasMediaRecorder,
    processRecognizedTurn,
    releaseAudio,
    scope,
    serverSttAvailable,
    setSafeVoiceState,
    stopMediaTracks,
    verifyMicrophoneAccess
  ]);

  startTurnCaptureRef.current = epoch => {
    void startTurnCapture(epoch);
  };

  const startRecording = useCallback(async (handler: TranscriptHandler, live = false) => {
    if (!canRecordAudio) {
      setVoiceError(speechAvailabilityMessage || 'Speech recognition is unavailable in this browser.');
      setSafeVoiceState('error');
      return;
    }

    const epoch = ++sessionEpochRef.current;
    handlerRef.current = handler;
    liveRef.current = live;
    mutedRef.current = false;
    inFlightTurnRef.current = false;
    emptyLiveTurnsRef.current = 0;

    setIsLiveMode(live);
    setIsMuted(false);
    setTranscriptDraft('');
    setInterimTranscript('');
    setVoiceError('');

    await startTurnCapture(epoch);
  }, [canRecordAudio, setSafeVoiceState, speechAvailabilityMessage, startTurnCapture]);

  const start = useCallback((handler: TranscriptHandler) => startRecording(handler, false), [startRecording]);
  const startLive = useCallback((handler: TranscriptHandler) => startRecording(handler, true), [startRecording]);

  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      finishRecorder(false);
      return;
    }
    if (speechRecognitionRef.current) {
      try { speechRecognitionRef.current.stop(); } catch { /* Ignore */ }
    }
  }, [finishRecorder]);

  const cancelRecording = useCallback(() => {
    stop();
    if (mountedRef.current) setVoiceError('');
  }, [stop]);

  const toggleMute = useCallback(() => {
    if (!liveRef.current) return;
    const nextMuted = !mutedRef.current;
    mutedRef.current = nextMuted;
    setIsMuted(nextMuted);

    if (nextMuted) {
      // Stop active mic capture immediately while preserving the live conversation session
      clearTimers();
      abortBrowserRecognition();
      finishRecorder(true);
      stopMediaTracks();
      setIsListening(false);
      setInterimTranscript('');
      if (voiceStateRef.current === 'listening' || voiceStateRef.current === 'requesting_permission') {
        setSafeVoiceState('paused');
      }
    } else if (!inFlightTurnRef.current && !isSpeakingRef.current && !isLoadingSpeechRef.current) {
      const epoch = ++sessionEpochRef.current;
      setVoiceError('');
      void startTurnCapture(epoch);
    }
  }, [abortBrowserRecognition, clearTimers, finishRecorder, setSafeVoiceState, startTurnCapture, stopMediaTracks]);

  const interrupt = useCallback(() => {
    const epoch = ++sessionEpochRef.current;
    inFlightTurnRef.current = false;
    emptyLiveTurnsRef.current = 0;
    onInterruptAIRef.current?.();
    synthesisAbortRef.current?.abort();
    synthesisAbortRef.current = null;
    releaseAudio();
    if (mountedRef.current) {
      setIsSpeaking(false);
      setIsLoadingSpeech(false);
      setIsPaused(false);
      setSpeakingMessageId(null);
      setIsProcessingAudio(false);
      setVoiceError('');
    }
    if (liveRef.current) {
      mutedRef.current = false;
      if (mountedRef.current) setIsMuted(false);
      void startTurnCapture(epoch);
    } else {
      setSafeVoiceState('idle');
    }
  }, [releaseAudio, setSafeVoiceState, startTurnCapture]);

  const resumeConversation = useCallback(() => {
    if (!liveRef.current) return;
    if (isSpeaking && isPaused) {
      resumePlayback();
      return;
    }
    const epoch = ++sessionEpochRef.current;
    mutedRef.current = false;
    emptyLiveTurnsRef.current = 0;
    if (mountedRef.current) {
      setIsMuted(false);
      setVoiceError('');
    }
    void startTurnCapture(epoch);
  }, [isPaused, isSpeaking, resumePlayback, startTurnCapture]);

  const confirmTranscript = useCallback(async () => {
    const transcript = transcriptDraft.trim();
    if (!transcript || !handlerRef.current || inFlightTurnRef.current) return;
    const epoch = sessionEpochRef.current;
    inFlightTurnRef.current = true;
    setIsProcessingAudio(true);
    setVoiceError('');
    setSafeVoiceState('ai_responding');
    try {
      const answer = await handlerRef.current(transcript);
      if (epoch !== sessionEpochRef.current || !mountedRef.current) return;
      setTranscriptDraft('');
      setIsProcessingAudio(false);
      if (typeof answer === 'string' && answer.trim() && canSpeak) {
        await speak(answer, undefined, epoch);
      }
      if (epoch === sessionEpochRef.current && mountedRef.current && voiceStateRef.current !== 'error') {
        setSafeVoiceState('idle');
      }
    } catch (error) {
      if (epoch === sessionEpochRef.current && mountedRef.current) {
        setIsProcessingAudio(false);
        setVoiceError(error instanceof Error ? error.message : 'The transcript could not be sent. You can edit it and retry.');
        setSafeVoiceState('error');
      }
    } finally {
      if (epoch === sessionEpochRef.current) {
        inFlightTurnRef.current = false;
      }
    }
  }, [canSpeak, setSafeVoiceState, speak, transcriptDraft]);

  const discardTranscript = useCallback(() => {
    setTranscriptDraft('');
    setInterimTranscript('');
    setVoiceError('');
    if (!liveRef.current) setSafeVoiceState('idle');
  }, [setSafeVoiceState]);

  const clearError = useCallback(() => {
    setVoiceError('');
    if (voiceStateRef.current === 'error') {
      setSafeVoiceState(liveRef.current ? 'paused' : 'idle');
    }
  }, [setSafeVoiceState]);

  useEffect(() => () => {
    mountedRef.current = false;
    sessionEpochRef.current += 1;
    liveRef.current = false;
    clearTimers();
    abortBrowserRecognition();
    finishRecorder(true);
    stopMediaTracks();
    transcriptionAbortRef.current?.abort();
    synthesisAbortRef.current?.abort();
    releaseAudio();
  }, [abortBrowserRecognition, clearTimers, finishRecorder, releaseAudio, stopMediaTracks]);

  return {
    supported,
    canRecordAudio,
    canRecordVoiceMessage,
    canSpeak,
    canLiveVoice,
    serverSttAvailable,
    serverTtsAvailable,
    speechAvailabilityMessage,
    audioStatus,
    voiceState,
    voiceStateLabel: getVoiceStateLabel(voiceState, isMuted),
    isListening,
    isProcessingAudio,
    recordingDurationMs,
    transcriptDraft,
    setTranscriptDraft,
    interimTranscript,
    confirmTranscript,
    discardTranscript,
    cancelRecording,
    isSpeaking,
    isLoadingSpeech,
    speakingMessageId,
    isPaused,
    isLiveMode,
    isMuted,
    voiceError,
    clearError,
    start,
    startRecording: (handler: TranscriptHandler) => startRecording(handler, false),
    startLive,
    stopRecording,
    speak,
    pausePlayback,
    resumePlayback,
    stopSpeaking,
    toggleMute,
    interrupt,
    resumeConversation,
    stop
  };
}
