import { useCallback, useRef, useState } from 'react';

type SpeechResultEvent = Event & { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: Event & { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

export function useAssistantVoice() {
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLiveMode, setIsLiveMode] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const handlerRef = useRef<((transcript: string) => Promise<string | void>) | null>(null);
  const liveRef = useRef(false);
  const startRef = useRef<((live: boolean) => void) | null>(null);

  const supported = typeof window !== 'undefined' && Boolean(
    (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition
  ) && 'speechSynthesis' in window;

  const stop = useCallback(() => {
    liveRef.current = false;
    setIsLiveMode(false);
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setIsListening(false);
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
    setIsPaused(false);
  }, []);

  const speak = useCallback((text: string): Promise<void> => {
    if (!('speechSynthesis' in window)) {
      setVoiceError('Speech playback is unavailable in this browser.');
      return Promise.resolve();
    }
    window.speechSynthesis.cancel();
    return new Promise(resolve => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.onstart = () => { setIsSpeaking(true); setIsPaused(false); };
      utterance.onend = () => { setIsSpeaking(false); setIsPaused(false); resolve(); };
      utterance.onerror = () => { setIsSpeaking(false); setIsPaused(false); resolve(); };
      window.speechSynthesis.speak(utterance);
      setVoiceError('');
    });
  }, []);

  const pausePlayback = useCallback(() => {
    window.speechSynthesis?.pause();
    setIsPaused(true);
  }, []);

  const resumePlayback = useCallback(() => {
    window.speechSynthesis?.resume();
    setIsPaused(false);
  }, []);

  const start = useCallback((handler: (transcript: string) => Promise<string | void>, live = false) => {
    const speechWindow = window as SpeechWindow;
    const Constructor = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Constructor) {
      setVoiceError('Speech recognition is unavailable in this browser. Text chat remains available.');
      return;
    }
    handlerRef.current = handler;
    liveRef.current = live;
    setIsLiveMode(live);
    setVoiceError('');
    const recognition = new Constructor();
    recognition.lang = navigator.language || 'en-US';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = event => {
      let transcript = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) transcript += result[0].transcript;
      }
      if (!transcript.trim()) return;
      setIsListening(false);
      void (async () => {
        try {
          const answer = await handlerRef.current?.(transcript.trim());
          if (answer) await speak(answer);
        } catch {
          // The text assistant renders its own error and retry state.
        } finally {
          if (liveRef.current) window.setTimeout(() => startRef.current?.(true), 450);
        }
      })();
    };
    recognition.onerror = event => {
      setIsListening(false);
      const detail = event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Microphone permission was denied. Allow microphone access in your browser settings.'
        : event.error === 'no-speech'
          ? 'No speech was detected. Try speaking again.'
          : `Speech input failed${event.error ? ` (${event.error})` : ''}. Text chat remains available.`;
      setVoiceError(detail);
      if (event.error === 'no-speech' && liveRef.current) {
        window.setTimeout(() => startRef.current?.(true), 500);
      }
      if (event.error !== 'no-speech') {
        liveRef.current = false;
        setIsLiveMode(false);
      }
    };
    recognition.onend = () => setIsListening(false);
    recognitionRef.current?.abort();
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setIsListening(true);
    } catch {
      setVoiceError('The microphone could not start. Check permissions and try again.');
      liveRef.current = false;
      setIsLiveMode(false);
    }
  }, [speak]);

  startRef.current = live => {
    if (!handlerRef.current) return;
    start(handlerRef.current, live);
  };

  return { supported, isListening, isSpeaking, isPaused, isLiveMode, voiceError, start, startLive: (handler: (transcript: string) => Promise<string | void>) => start(handler, true), speak, pausePlayback, resumePlayback, stop };
}
