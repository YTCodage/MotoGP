const VOICE_PREFERENCE_KEY = 'motogp-voice-enabled';

const SPEAKER_PROFILES = Object.freeze({
  commentator: {
    label: 'COMMENTATEUR',
    rate: 1.06,
    pitch: 1.06,
    volume: 0.92
  },
  marc: {
    label: 'MARC · INSTRUCTEUR',
    rate: 0.96,
    pitch: 0.88,
    volume: 0.88
  }
});

export function getMarcAdvice(telemetry = {}, inputs = {}) {
  if (telemetry.crashed) {
    return {
      key: 'crash',
      text: 'Relève-toi sans te précipiter. Regarde loin, repars doucement et retrouve une trajectoire propre.'
    };
  }
  if (telemetry.weatherRain && telemetry.tireType === 'slick') {
    return {
      key: 'wet-slicks',
      text: 'Attention, tu es en slicks sous la pluie. Redresse la moto au freinage et passe aux pneus pluie au box avec B.'
    };
  }
  if (telemetry.surface === 'gravel') {
    return {
      key: 'gravel',
      text: 'Tu es dans le gravier. Coupe un peu les gaz, garde le guidon souple et rejoins le bitume sans geste brusque.'
    };
  }

  const lean = Math.abs(Number(telemetry.leanAngleDeg) || 0);
  const risk = Math.max(Number(telemetry.fallRisk) || 0, Number(telemetry.fallRiskMeter) || 0);
  if (risk >= 0.52) {
    return {
      key: 'high-fall-risk',
      text: 'Le risque de chute monte. Relâche un peu l’angle, évite de freiner sur la moto couchée et laisse-la respirer.'
    };
  }
  if ((Number(inputs.brake) || 0) >= 0.55 && lean >= 28) {
    return {
      key: 'braking-leaned',
      text: 'Freine plus tôt et garde la moto droite. Relâche le frein progressivement avant de plonger dans le virage.'
    };
  }
  if (lean >= 60) {
    return {
      key: 'extreme-lean',
      text: 'Tu approches de l’angle extrême. Regarde la sortie et réduis légèrement l’inclinaison pour garder de la marge.'
    };
  }
  return {
    key: 'general',
    text: 'Regarde loin vers la sortie, freine moto droite, puis incline progressivement. La régularité fait gagner du temps.'
  };
}

export class RaceVoiceDirector {
  constructor({ onMessage = () => {}, windowRef = globalThis.window, storage } = {}) {
    this.onMessage = onMessage;
    this.windowRef = windowRef || null;
    this.speechSynthesis = this.windowRef?.speechSynthesis || null;
    this.Utterance = this.windowRef?.SpeechSynthesisUtterance || globalThis.SpeechSynthesisUtterance || null;
    this.supported = Boolean(this.speechSynthesis && typeof this.speechSynthesis.speak === 'function' && this.Utterance);
    this.storage = storage === undefined ? this.getBrowserStorage() : storage;
    this.enabled = this.readPreference();
    this.voices = [];
    this.queue = [];
    this.speaking = false;
    this.currentUtterance = null;
    this.lastMessage = null;
    this.refreshVoices = this.refreshVoices.bind(this);

    if (this.supported) {
      if (typeof this.speechSynthesis.addEventListener === 'function') {
        this.speechSynthesis.addEventListener('voiceschanged', this.refreshVoices);
      } else {
        this.speechSynthesis.onvoiceschanged = this.refreshVoices;
      }
      this.refreshVoices();
    }
  }

  getBrowserStorage() {
    try {
      return this.windowRef?.localStorage || null;
    } catch (error) {
      return null;
    }
  }

  readPreference() {
    try {
      const stored = this.storage?.getItem(VOICE_PREFERENCE_KEY);
      return stored === null ? true : stored !== 'false';
    } catch (error) {
      return true;
    }
  }

  refreshVoices() {
    if (!this.supported) return [];
    try {
      this.voices = this.speechSynthesis.getVoices() || [];
    } catch (error) {
      this.voices = [];
    }
    return this.voices;
  }

  selectVoice(speaker) {
    const frenchVoices = this.voices.filter(voice => String(voice.lang || '').toLowerCase().startsWith('fr'));
    if (!frenchVoices.length) return null;
    const commentatorVoice = frenchVoices.find(voice => String(voice.lang).toLowerCase() === 'fr-fr') || frenchVoices[0];
    if (speaker === 'marc') {
      return frenchVoices.find(voice => voice !== commentatorVoice) || commentatorVoice;
    }
    return commentatorVoice;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this.cancel();
    try {
      this.storage?.setItem(VOICE_PREFERENCE_KEY, String(this.enabled));
    } catch (error) {
      // Voice preference remains usable for this session when storage is unavailable.
    }
    return this.enabled;
  }

  toggleEnabled() {
    return this.setEnabled(!this.enabled);
  }

  cancel() {
    this.queue = [];
    if (this.supported) {
      try { this.speechSynthesis.cancel(); } catch (error) {}
    }
    this.speaking = false;
    this.currentUtterance = null;
  }

  say(speaker, text, { interrupt = false } = {}) {
    const role = speaker === 'marc' ? 'marc' : 'commentator';
    const content = String(text || '').trim();
    if (!content) return false;

    const message = { speaker: role, label: SPEAKER_PROFILES[role].label, text: content };
    this.lastMessage = message;
    if (!this.supported || !this.enabled) {
      this.notify(message);
      return false;
    }

    if (interrupt) this.cancel();
    this.queue.push(message);
    // Keep the live radio from accumulating stale play-by-play if the device is busy.
    if (this.queue.length > 4) this.queue.shift();
    this.playNext();
    return true;
  }

  replayLast() {
    if (!this.lastMessage) return false;
    return this.say(this.lastMessage.speaker, this.lastMessage.text, { interrupt: true });
  }

  notify(message) {
    try { this.onMessage(message); } catch (error) {}
  }

  playNext() {
    if (!this.supported || !this.enabled || this.speaking || !this.queue.length) return;
    const message = this.queue.shift();
    const profile = SPEAKER_PROFILES[message.speaker];
    let utterance;
    try {
      utterance = new this.Utterance(message.text);
      utterance.lang = 'fr-FR';
      utterance.rate = profile.rate;
      utterance.pitch = profile.pitch;
      utterance.volume = profile.volume;
      const voice = this.selectVoice(message.speaker);
      if (voice) utterance.voice = voice;
      this.currentUtterance = utterance;
      this.speaking = true;
      this.notify(message);
      const finish = () => {
        if (this.currentUtterance !== utterance) return;
        this.currentUtterance = null;
        this.speaking = false;
        this.playNext();
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      this.speechSynthesis.speak(utterance);
    } catch (error) {
      this.currentUtterance = null;
      this.speaking = false;
      this.notify(message);
      this.playNext();
    }
  }
}
