import { strict as assert } from "node:assert";
import { checkBrowser } from "./check-browser.ts";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { captureListing } from "./store-images.ts";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

import { storeEligible } from "./eligible.ts";
import { archives } from "./archive-spec.ts";

const executableCandidates = [
  process.env["CHROME_PATH"],
  process.platform === "darwin" &&
    "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  process.platform === "darwin" && "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "chrome-for-testing",
  "chromium",
  "chromium-browser",
].filter((item): item is string => typeof item === "string" && item.length > 0);

function extensionId(path: string) {
  return [...createHash("sha256").update(path).digest().subarray(0, 16)]
    .flatMap((byte) => [
      String.fromCharCode(97 + (byte >> 4)),
      String.fromCharCode(97 + (byte & 15)),
    ])
    .join("");
}

function wait(milliseconds: number) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));
}

async function waitForFile(path: string, processHandle: import("node:child_process").ChildProcess) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (processHandle.exitCode !== null || processHandle.signalCode !== null) {
      throw new Error(`Chromium exited with code ${processHandle.exitCode}.`);
    }

    try {
      return readFileSync(path, "utf8");
    } catch (error) {
      if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") {
        throw error;
      }
    }
    await wait(100);
  }
  throw new Error("Timed out waiting for Chromium's DevTools endpoint.");
}

export async function evaluate(url: string | WebSocket, expression: string): Promise<unknown> {
  const result = await command(url, "Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

async function connect(webSocketUrl: string) {
  const socket = new WebSocket(webSocketUrl);
  await new Promise((resolvePromise, reject) => {
    socket.addEventListener("open", resolvePromise, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });

  return socket;
}
interface Results {
  "Page.captureScreenshot": { data: string };
  "Page.reload": unknown;
  "Emulation.setDeviceMetricsOverride": unknown;
  "Accessibility.getFullAXTree": {
    nodes: { ignored: boolean; role?: { value: string }; name?: { value: string } }[];
  };
  "Runtime.evaluate": {
    exceptionDetails?: { exception?: { description?: string }; text: string };
    result: { value: unknown };
  };
}
export async function command<M extends keyof Results>(
  target: string | WebSocket,
  method: M,
  params: Record<string, unknown>,
): Promise<Results[M]> {
  const socket = typeof target === "string" ? await connect(target) : target;
  try {
    socket.send(
      JSON.stringify({
        id: 1,
        method,
        params,
      }),
    );
    return await new Promise<Results[M]>((resolvePromise, reject) => {
      const timeout = setTimeout(() => reject(new Error("DevTools evaluation timed out.")), 10_000);
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id !== 1) {
          return;
        }
        clearTimeout(timeout);
        if (message.error) {
          reject(new Error(message.error.message));
        } else {
          resolvePromise(message.result);
        }
      };
    });
  } finally {
    if (typeof target === "string") {
      socket.close();
    }
  }
}

async function findExecutable() {
  for (const candidate of executableCandidates) {
    if (candidate.includes("/")) {
      try {
        await import("node:fs/promises").then(({ access }) => access(candidate));
        return candidate;
      } catch {}
    } else {
      const child = spawn("sh", ["-c", `command -v "$1"`, "sh", candidate], {
        stdio: ["ignore", "pipe", "ignore"],
      });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      if ((await new Promise((resolvePromise) => child.on("close", resolvePromise))) === 0) {
        return output.trim();
      }
    }
  }
  throw new Error(
    "Chrome for Testing or Chromium was not found. Set CHROME_PATH to its executable.",
  );
}

const executable = await findExecutable();
const profileDirectory = mkdtempSync(join(tmpdir(), "extension-smoke-"));
const extensions = archives.map(({ extension, page, background = false }) => {
  const path = resolve("extensions", extension, "dist");
  return { extension, page: page ?? null, background, path, id: extensionId(path) };
});
const extensionPaths = extensions.map(({ path }) => path).join(",");
const arguments_ = [
  "--headless",
  "--disable-background-networking",
  "--host-resolver-rules=MAP *.test ~NOTFOUND",
  `--user-data-dir=${profileDirectory}`,
  "--remote-debugging-port=0",
  "--no-first-run",
  "--no-default-browser-check",
  `--disable-extensions-except=${extensionPaths}`,
  `--load-extension=${extensionPaths}`,
];

if (process.platform === "linux" && process.env["GITHUB_ACTIONS"] === "true") {
  arguments_.push("--no-sandbox");
}
arguments_.push("about:blank");

const browser = spawn(executable, arguments_, { stdio: ["ignore", "ignore", "pipe"] });
let verifySnapshot = false;
const failures: Error[] = [];
let standardError = "";
const collectStandardError = (chunk: Buffer) => (standardError += chunk);
const browserClosed = new Promise((resolvePromise) => browser.once("close", resolvePromise));
browser.stderr.on("data", collectStandardError);

try {
  const [port] = (await waitForFile(join(profileDirectory, "DevToolsActivePort"), browser))
    .trim()
    .split("\n");
  const origin = `http://127.0.0.1:${port}`;

  for (const extension of extensions) {
    if (extension.page === null) {
      console.log(`Loaded ${extension.extension} (${extension.id}, no extension page).`);
      continue;
    }

    const url = `chrome-extension://${extension.id}/${extension.page}`;
    const response = await fetch(`${origin}/json/new?${encodeURI(url)}`, {
      method: "PUT",
    });
    if (!response.ok) {
      throw new Error(`Could not open ${url}: HTTP ${response.status}.`);
    }
    const target: { webSocketDebuggerUrl: string } = await response.json();

    let state: { id: unknown; ready: unknown } | undefined;
    for (let attempt = 0; attempt < 100 && !state?.ready; attempt += 1) {
      const result = await evaluate(
        target.webSocketDebuggerUrl,
        "({ id: globalThis.chrome?.runtime?.id ?? null, ready: document.documentElement?.dataset.extensionReady === 'true' })",
      );
      if (!result || typeof result !== "object" || !("ready" in result) || !("id" in result)) {
        throw Error("Invalid startup response");
      }
      state = result;
      if (state?.id !== extension.id || !state.ready) {
        await wait(100);
      }
    }

    if (state?.id !== extension.id || !state.ready) {
      throw new Error(
        `${extension.extension} did not finish startup (received ${JSON.stringify(state)}).`,
      );
    }
    {
      const socket = await connect(target.webSocketDebuggerUrl);
      try {
        await checkBrowser(extension.extension, socket, command, evaluate);
        if (
          process.argv.includes("--store-images") &&
          storeEligible.includes(extension.extension)
        ) {
          await captureListing(extension, socket, command, evaluate);
        }
      } catch (error) {
        failures.push(new Error(extension.extension + " browser checks failed", { cause: error }));
        continue;
      } finally {
        socket.close();
      }
    }
    console.log(`Loaded ${extension.extension} (${extension.id}).`);
  }

  const backgroundIds = new Set(
    extensions.filter(({ background }) => background).map(({ id }) => id),
  );
  for (let attempt = 0; attempt < 50 && backgroundIds.size > 0; attempt += 1) {
    const targets: { type: string; url: string }[] = await fetch(`${origin}/json/list`).then(
      (response) => response.json(),
    );
    for (const target of targets) {
      if (target.type !== "service_worker") {
        continue;
      }
      const match = /^chrome-extension:\/\/([a-p]{32})\//.exec(target.url);
      if (match?.[1]) {
        backgroundIds.delete(match[1]);
      }
    }
    if (backgroundIds.size > 0) {
      await wait(100);
    }
  }
  if (backgroundIds.size > 0) {
    throw new Error(`Background service workers did not start: ${[...backgroundIds].join(", ")}.`);
  }
  verifySnapshot = true;
} catch (error) {
  if (standardError && error instanceof Error) {
    error.message += `\nChromium stderr:\n${standardError}`;
  }
  throw error;
} finally {
  if (browser.exitCode === null && browser.signalCode === null) {
    browser.kill("SIGTERM");
  }

  const closedGracefully = await Promise.race([
    browserClosed.then(() => true),
    wait(5_000).then(() => false),
  ]);
  if (!closedGracefully) {
    browser.kill("SIGKILL");
    await browserClosed;
  }

  browser.stderr.off("data", collectStandardError);
  browser.removeAllListeners();
  try {
    if (verifySnapshot) {
      assert.ok(closedGracefully, "Chrome did not flush its profile");
      const dist = "../extensions/export-saved-groups/dist/";
      const { readGroups }: typeof import("../extensions/export-saved-groups/src/groups.ts") =
        await import(dist + "groups.js");
      const { savedRecords }: typeof import("../extensions/export-saved-groups/src/leveldb.ts") =
        await import(dist + "leveldb.js");
      const directory = join(profileDirectory, "Default", "Sync Data", "LevelDB");
      const files = readdirSync(directory).map(
        (name) => new File([readFileSync(join(directory, name))], name),
      );
      const { groups, skipped, orphaned } = readGroups(await savedRecords(files));
      assert.equal(skipped + orphaned, 0);
      assert.deepEqual(
        groups.map((group) => group.tabs.map((tab) => tab.url)),
        [["https://second.test/", "https://first.test/"]],
      );
      console.log("Verified saved group order against Chrome's LevelDB snapshot.");
    }
  } catch (error) {
    failures.push(new Error("Saved group snapshot failed", { cause: error }));
  } finally {
    rmSync(profileDirectory, { force: true, maxRetries: 10, recursive: true, retryDelay: 100 });
  }
}

if (failures.length) {
  throw new AggregateError(failures, "Browser scenarios failed");
}
console.log(`Smoke-tested ${archives.length} unpacked extensions with ${basename(executable)}.`);
