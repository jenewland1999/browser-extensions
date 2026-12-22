import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

async function request(url, init) {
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
export async function submit(env, bytes, send = request, pause = (ms) => wait(ms)) {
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
    SLUG === "servicenow-advanced-service-view" ||
    UNLISTED !== "true" ||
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
  if (!token.access_token) {
    throw new Error("OAuth refresh failed");
  }
  const origin = "https://chromewebstore.googleapis.com";
  const item = `/v2/publishers/${PUBLISHER_ID}/items/${ITEM_ID}`;
  const headers = { Authorization: `Bearer ${token.access_token}` };
  const status = () => send(origin + item + ":fetchStatus", { headers });
  const before = await status();
  if (
    before.publishedItemRevisionStatus?.state !== "PUBLISHED" ||
    before.submittedItemRevisionStatus ||
    before.lastAsyncUploadState === "IN_PROGRESS"
  ) {
    throw new Error("Require an existing publication with no pending revision or upload");
  }
  const channels = before.publishedItemRevisionStatus.distributionChannels;
  if (
    !channels?.length ||
    channels.some(
      (c) => !c.crxVersion || c.crxVersion.localeCompare(VERSION, "en", { numeric: true }) >= 0,
    )
  ) {
    throw Error("Expected a newer version. Inspect the dashboard before retrying.");
  }
  const upload = await send(origin + "/upload" + item + ":upload", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/zip" },
    body: bytes,
  });
  if (upload.uploadState === "SUCCEEDED" && upload.crxVersion !== VERSION) {
    throw new Error("Unexpected uploaded version");
  }
  let state = upload.uploadState;
  for (let i = 0; state === "IN_PROGRESS" && i < 30; i++) {
    await pause(5000);
    state = (await status()).lastAsyncUploadState;
  }
  if (state !== "SUCCEEDED") {
    throw new Error("Upload incomplete. Inspect the dashboard.");
  }
  const ready = await status();
  if (
    ready.submittedItemRevisionStatus ||
    ready.publishedItemRevisionStatus?.state !== "PUBLISHED"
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
  const revision = after.submittedItemRevisionStatus ?? after.publishedItemRevisionStatus;
  if (
    !revision?.distributionChannels?.some((channel) => channel.crxVersion === VERSION) ||
    !["PENDING_REVIEW", DELIVERY === "staged-review" ? "STAGED" : "PUBLISHED"].includes(
      revision.state,
    )
  ) {
    throw new Error(
      "Submission sent but unconfirmed. Inspect version and state in the dashboard before any retry.",
    );
  }
  console.log("Review submission", result.state, revision.state, VERSION);
}
if (import.meta.main) {
  await submit(process.env, readFileSync(process.argv[2]));
}
