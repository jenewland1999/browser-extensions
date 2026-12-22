import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

import { archives } from "./archive-spec.ts";

type Send = (url: string, init: RequestInit) => Promise<unknown>;
type ResponseFields = Record<string, unknown>;

function fields(value: unknown): ResponseFields {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Error("Unexpected store response");
  }
  return value as ResponseFields;
}

function versions(revision: ResponseFields): string[] {
  const channels = revision["distributionChannels"];
  if (!Array.isArray(channels) || !channels.length) {
    throw Error("Missing store distribution channels");
  }
  return channels.map((channel) => {
    const version = fields(channel)["crxVersion"];
    if (typeof version !== "string" || !/^\d+(?:\.\d+){0,3}$/.test(version)) {
      throw Error("Invalid store version");
    }
    return version;
  });
}

async function request(url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) {
    throw new Error(
      `Store request failed (HTTP ${response.status}). Inspect the dashboard before retrying.`,
    );
  }
  return response.json();
}

// No dependency installation or extension code in the credential-bearing step.
export async function submit(
  env: NodeJS.ProcessEnv,
  bytes: Uint8Array<ArrayBuffer>,
  transport: Send = request,
  pause = (ms: number) => wait(ms),
) {
  const send = async (url: string, init: RequestInit) => fields(await transport(url, init));
  const {
    PUBLISHER_ID,
    ITEM_ID,
    SLUG,
    ITEM_SLUG,
    DELIVERY,
    UNLISTED,
    CLIENT_ID,
    CLIENT_SECRET,
    REFRESH_TOKEN,
    DIGEST,
    VERSION,
  } = env;
  if (
    !/^[a-p]{32}$/.test(ITEM_ID ?? "") ||
    !SLUG ||
    SLUG !== ITEM_SLUG ||
    !archives.some((item) => item.extension === SLUG) ||
    UNLISTED !== "true" ||
    !VERSION ||
    !/^\d+\.\d+\.\d+$/.test(VERSION) ||
    !DELIVERY ||
    !["staged-review", "publish-after-review"].includes(DELIVERY) ||
    !/^[a-zA-Z0-9_-]+$/.test(PUBLISHER_ID ?? "") ||
    !CLIENT_ID ||
    !CLIENT_SECRET ||
    !REFRESH_TOKEN
  ) {
    throw new Error("Check publisher credentials and confirmed unlisted item ID");
  }
  if (createHash("sha256").update(bytes).digest("hex") !== DIGEST) {
    throw new Error("Release digest mismatch");
  }
  const token = await send("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      refresh_token: REFRESH_TOKEN,
    }),
  });
  if (typeof token["access_token"] !== "string" || !token["access_token"]) {
    throw new Error("OAuth refresh failed");
  }
  const origin = "https://chromewebstore.googleapis.com";
  const item = `/v2/publishers/${PUBLISHER_ID}/items/${ITEM_ID}`;
  const headers = { Authorization: `Bearer ${token["access_token"]}` };
  const status = () => send(origin + item + ":fetchStatus", { headers });
  const before = await status();
  if (
    fields(before["publishedItemRevisionStatus"])["state"] !== "PUBLISHED" ||
    before["submittedItemRevisionStatus"] ||
    before["lastAsyncUploadState"] === "IN_PROGRESS"
  ) {
    throw new Error("Require an existing publication with no pending revision or upload");
  }
  const channels = versions(fields(before["publishedItemRevisionStatus"]));
  if (channels.some((c) => c.localeCompare(VERSION, "en", { numeric: true }) >= 0)) {
    throw Error("Expected a newer version. Inspect the dashboard before retrying.");
  }
  const upload = await send(origin + "/upload" + item + ":upload", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/zip" },
    body: bytes,
  });
  if (upload["uploadState"] === "SUCCEEDED" && upload["crxVersion"] !== VERSION) {
    throw new Error("Unexpected uploaded version");
  }
  let state = upload["uploadState"];
  for (let i = 0; state === "IN_PROGRESS" && i < 30; i++) {
    await pause(5000);
    state = (await status())["lastAsyncUploadState"];
  }
  if (state !== "SUCCEEDED") {
    throw new Error("Upload incomplete. Inspect the dashboard.");
  }
  const ready = await status();
  if (
    ready["submittedItemRevisionStatus"] ||
    fields(ready["publishedItemRevisionStatus"])["state"] !== "PUBLISHED"
  ) {
    throw new Error("Concurrent submission detected");
  }
  const result = await send(origin + item + ":publish", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      publishType: DELIVERY === "staged-review" ? "STAGED_PUBLISH" : "DEFAULT_PUBLISH",
      skipReview: false,
    }),
  });
  const after = await status();
  const revision = fields(
    after["submittedItemRevisionStatus"] ?? after["publishedItemRevisionStatus"],
  );
  if (
    typeof revision["state"] !== "string" ||
    !versions(revision).includes(VERSION) ||
    !["PENDING_REVIEW", DELIVERY === "staged-review" ? "STAGED" : "PUBLISHED"].includes(
      revision["state"],
    )
  ) {
    throw new Error(
      "Submission sent but unconfirmed. Inspect version and state in the dashboard before any retry.",
    );
  }
  console.log("Review submission", result["state"], revision["state"], VERSION);
}
if (import.meta.main) {
  const path = process.argv[2];
  if (!path) {
    throw Error("Missing verified ZIP path");
  }
  await submit(process.env, readFileSync(path));
}
