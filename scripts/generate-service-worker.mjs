import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";

const DIST_DIRECTORY = resolve("dist");
const SERVICE_WORKER_FILE = "service-worker.js";
const REQUIRED_PNGS = new Map([
  ["icons/icon-192.png", 192],
  ["icons/icon-512.png", 512],
  ["icons/icon-maskable-512.png", 512],
]);

const files = (await listFiles(DIST_DIRECTORY))
  .filter((file) => file !== SERVICE_WORKER_FILE)
  .sort((left, right) => left.localeCompare(right, "en"));

for (const required of ["index.html", "manifest.webmanifest", ...REQUIRED_PNGS.keys()]) {
  if (!files.includes(required)) {
    throw new Error(`Production build is missing required PWA asset ${required}.`);
  }
}

for (const [file, size] of REQUIRED_PNGS) {
  await verifySquarePng(resolve(DIST_DIRECTORY, file), size);
}

const hash = createHash("sha256");
for (const file of files) {
  hash.update(file);
  hash.update("\0");
  hash.update(await readFile(resolve(DIST_DIRECTORY, file)));
}
const version = hash.digest("hex").slice(0, 16);
const precachePaths = ["./", ...files.map((file) => `./${file}`)];
const source = renderServiceWorker(version, precachePaths);
await writeFile(resolve(DIST_DIRECTORY, SERVICE_WORKER_FILE), source, "utf8");
console.log(
  `Generated ${SERVICE_WORKER_FILE} with ${precachePaths.length.toString()} precached resources (cache ${version}).`,
);

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const output = [];
  for (const entry of entries) {
    const absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      output.push(...await listFiles(absolute));
    } else if (entry.isFile()) {
      output.push(relative(DIST_DIRECTORY, absolute).split(sep).join("/"));
    }
  }
  return output;
}

async function verifySquarePng(file, expectedSize) {
  const data = await readFile(file);
  const signature = "89504e470d0a1a0a";
  if (data.length < 24 || data.subarray(0, 8).toString("hex") !== signature) {
    throw new Error(`${file} is not a valid PNG file.`);
  }
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  if (width !== expectedSize || height !== expectedSize) {
    throw new Error(
      `${file} is ${width.toString()}x${height.toString()}; expected ${expectedSize.toString()}x${expectedSize.toString()}.`,
    );
  }
}

function renderServiceWorker(version, precachePaths) {
  return `"use strict";

const CACHE_PREFIX = "virtual-gameboy-shell-";
const CACHE_NAME = CACHE_PREFIX + ${JSON.stringify(version)};
const PRECACHE_PATHS = ${JSON.stringify(precachePaths, null, 2)};
const SCOPE_URL = new URL("./", self.location.href);
const INDEX_URL = new URL("./index.html", SCOPE_URL).href;
const PRECACHE_URLS = new Set(
  PRECACHE_PATHS.map((path) => new URL(path, SCOPE_URL).href),
);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_PATHS)),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== SCOPE_URL.origin) {
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match(INDEX_URL, { ignoreVary: true });
        return cached ?? Response.error();
      }),
    );
    return;
  }
  if (!PRECACHE_URLS.has(url.href)) {
    return;
  }
  event.respondWith(
    caches.match(request, { ignoreVary: true }).then(
      (cached) => cached ?? fetch(request),
    ),
  );
});
`;
}
