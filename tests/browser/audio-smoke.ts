import { BrowserAudio } from "../../src/web/audio";

const NATIVE_SAMPLES_PER_INTERVAL = 22_000;
const requestedTransport = new URLSearchParams(window.location.search).get("transport");
const forceMessageTransport = requestedTransport === "message";
const browserAudio = new BrowserAudio({ forceMessageTransport });
const enableButton = requireElement<HTMLButtonElement>("#enable");
const cycleButton = requireElement<HTMLButtonElement>("#cycle");
const status = requireElement<HTMLOutputElement>("#status");
enableButton.textContent = forceMessageTransport
  ? "Enable fallback audio"
  : "Enable shared audio";
let producerInterval: number | null = null;

enableButton.addEventListener("click", () => {
  enableButton.disabled = true;
  void browserAudio.enable().then(
    () => {
      cycleButton.disabled = false;
      producerInterval = window.setInterval(produceSamples, 20);
      window.setInterval(updateStatus, 50);
      updateStatus();
    },
    (error: unknown) => {
      enableButton.disabled = false;
      status.textContent = error instanceof Error ? error.message : "Audio failed.";
      status.dataset.result = "failed";
    },
  );
});

cycleButton.addEventListener("click", () => {
  cycleButton.disabled = true;
  void browserAudio.suspend()
    .then(() => browserAudio.resume())
    .then(() => browserAudio.suspend())
    .then(() => browserAudio.resume())
    .then(
      () => {
        cycleButton.disabled = false;
        updateStatus();
      },
      (error: unknown) => {
        status.textContent = error instanceof Error ? error.message : "Lifecycle failed.";
        status.dataset.result = "failed";
      },
    );
});

window.addEventListener("pagehide", () => {
  if (producerInterval !== null) {
    window.clearInterval(producerInterval);
  }
  void browserAudio.suspend().catch(() => undefined);
});

function produceSamples(): void {
  for (let sample = 0; sample < NATIVE_SAMPLES_PER_INTERVAL; sample += 1) {
    const amplitude = (sample & 0x20) === 0 ? 0.25 : -0.25;
    browserAudio.onNativeSample(amplitude, -amplitude);
  }
}

function updateStatus(): void {
  status.dataset.transport = browserAudio.mode;
  status.dataset.contextState = browserAudio.contextState;
  status.dataset.fillFrames = browserAudio.fillFrames.toString();
  status.dataset.underruns = browserAudio.underruns.toString();
  status.dataset.recycledBuffers = browserAudio.recycledBuffers.toString();
  status.dataset.result =
    browserAudio.mode === (forceMessageTransport ? "message" : "shared") &&
    browserAudio.contextState === "running" &&
    browserAudio.recycledBuffers > 0 &&
    !browserAudio.failed
      ? "passed"
      : "warming-up";
  status.textContent = JSON.stringify(status.dataset);
}

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Required element ${selector} was not found.`);
  }
  return element;
}
