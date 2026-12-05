import assert from "node:assert/strict";
import test from "node:test";

const RATE_KEY = "solace-speak-rate";

class FakeUtterance {
  text: string;
  rate = 1;
  pitch = 1;
  volume = 1;
  lang = "";
  voice: { name?: string; voiceURI?: string; lang?: string } | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onboundary: ((event: { charIndex?: number; charLength?: number; name?: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

const storage = new Map<string, string>();
const spoken: FakeUtterance[] = [];

function installBrowser() {
  storage.clear();
  spoken.length = 0;
  const voice = { name: "Local Voice", voiceURI: "local-voice", lang: "en-US" };
  globalThis.SpeechSynthesisUtterance = FakeUtterance as unknown as typeof SpeechSynthesisUtterance;
  Object.defineProperty(globalThis.navigator, "userAgent", { value: "node-test", configurable: true });
  globalThis.window = {
    localStorage: {
      getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
      setItem: (key: string, value: string) => {
        storage.set(key, String(value));
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
    speechSynthesis: {
      getVoices: () => [voice],
      cancel() {},
      speak(utterance: FakeUtterance) {
        spoken.push(utterance);
      },
      paused: false,
      resume() {},
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    dispatchEvent() {},
  } as unknown as Window & typeof globalThis;
  return voice;
}

installBrowser();

const { explicitSpokenRate, rememberRate, rememberVoice, speakAloud, spokenRate, SPOKEN_RATE_DEFAULT } = await import("./speech.ts");

async function speak(text: string, preview?: { rate?: number; voice?: string }) {
  spoken.length = 0;
  speakAloud(text, undefined, undefined, preview);
  await new Promise((resolve) => setTimeout(resolve, 180));
  return spoken[0];
}

test("an unsaved listener hears Solace at 1.10×", async () => {
  installBrowser();
  assert.equal(SPOKEN_RATE_DEFAULT, 1.1);
  assert.equal(explicitSpokenRate(null), null);
  assert.equal(spokenRate(), 1.1);
  const uttered = await speak("I'm here.");
  assert.ok(uttered);
  assert.equal(uttered.rate, 1.1);
  assert.equal(uttered.pitch, 1);
  assert.equal(uttered.voice, null);
  assert.equal(storage.has(RATE_KEY), false);
});

test("an explicit 1.00× override stays 1.00×", async () => {
  installBrowser();
  storage.set(RATE_KEY, "1.00");
  assert.equal(spokenRate(), 1);
  const uttered = await speak("I'm here.");
  assert.equal(uttered?.rate, 1);
  assert.equal(uttered?.pitch, 1);
  rememberRate(1);
  assert.equal(storage.get(RATE_KEY), "1");
  assert.equal(spokenRate(), 1);
});

test("other saved speeds, the preview control, and the chosen voice stay put", async () => {
  const voice = installBrowser();
  rememberRate(0.85);
  rememberVoice("local-voice");
  assert.equal(spokenRate(), 0.85);
  const saved = await speak("I'm here.");
  assert.equal(saved?.rate, 0.85);
  assert.equal(saved?.pitch, 1);
  assert.equal(saved?.voice, voice);
  const preview = await speak("I'm here.", { rate: 1.25, voice: "local-voice" });
  assert.equal(preview?.rate, 1.25);
  assert.equal(preview?.pitch, 1);
  assert.equal(preview?.voice, voice);
  assert.equal(storage.get(RATE_KEY), "0.85");
  storage.set(RATE_KEY, "nope");
  assert.equal(spokenRate(), 1.1);
});
