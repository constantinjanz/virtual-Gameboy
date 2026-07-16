export type OfflineWorkerState = "development" | "unsupported" | "ready" | "error";

export interface OfflineWorkerResult {
  readonly state: OfflineWorkerState;
  readonly message: string;
}

export async function registerOfflineWorker(): Promise<OfflineWorkerResult> {
  if (!import.meta.env.PROD) {
    return {
      state: "development",
      message: "Offline caching is enabled only in the production build.",
    };
  }
  if (!("serviceWorker" in navigator)) {
    return {
      state: "unsupported",
      message: "This browser does not support offline app caching.",
    };
  }
  try {
    await navigator.serviceWorker.register(
      `${import.meta.env.BASE_URL}service-worker.js`,
      {
        scope: import.meta.env.BASE_URL,
        updateViaCache: "none",
      },
    );
    await navigator.serviceWorker.ready;
    await waitForServiceWorkerControl();
    return {
      state: "ready",
      message: "Offline app shell ready. ROMs and saves remain only on this device.",
    };
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : "Unknown service-worker error.";
    return {
      state: "error",
      message: `Offline caching could not start: ${detail}`,
    };
  }
}

function waitForServiceWorkerControl(): Promise<void> {
  const serviceWorkers = navigator.serviceWorker;
  if (serviceWorkers.controller !== null) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const handleControllerChange = (): void => {
      window.clearTimeout(timeoutId);
      serviceWorkers.removeEventListener("controllerchange", handleControllerChange);
      resolve();
    };
    const timeoutId = window.setTimeout(() => {
      serviceWorkers.removeEventListener("controllerchange", handleControllerChange);
      reject(new Error("The offline worker did not take control of this page."));
    }, 5_000);
    serviceWorkers.addEventListener("controllerchange", handleControllerChange, { once: true });
    if (serviceWorkers.controller !== null) {
      handleControllerChange();
    }
  });
}
