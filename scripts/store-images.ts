import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

// Run only inside the smoke test's disposable Chrome profile.
export async function captureListing(
  { extension, page, path }: { extension: string; page: string | null; path: string },
  socket: WebSocket,
  command: typeof import("./smoke-chromium.ts").command,
  evaluate: typeof import("./smoke-chromium.ts").evaluate,
) {
  const output = join("release-assets", "listings", extension);
  mkdirSync(output, { recursive: true });
  const icon = readFileSync(join(path, "icons/icon-128.png"));
  writeFileSync(join(output, "icon.png"), icon);
  const run = (expression: string) => evaluate(socket, expression);
  async function resize(width: number, height: number) {
    await command(socket, "Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await run("document.fonts.ready.then(()=>true)");
    await wait(350);
  }
  async function screenshot(file: string) {
    const { data } = await command(socket, "Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    writeFileSync(join(output, file), Buffer.from(data, "base64"));
  }
  if (extension === "reading-list-manager") {
    const result = await run(`(async()=>{
 const {parseBookmarksHtml}=await import("./export.js");
 const {entries:items}=parseBookmarksHtml('<a href="https://example.org/">Example</a><a href="/relative">Relative</a><a href="javascript:void(0)">Invalid</a>');
 if(items.length!==1 || items[0].title!=="Example") return false;
 for(let i=0;i<3;i++) await chrome.readingList.addEntry({url:"https://example.org/"+i,title:"Example "+i,hasBeenRead:i===0});
 return true;
 })()`);
    if (!result) {
      throw new Error("Reading List import check failed");
    }
    await command(socket, "Page.reload", {});
    await wait(700);
    if ((await run('document.querySelector("#count")?.textContent')) !== "3") {
      throw new Error("Reading List fixture failed");
    }
  }
  // Centre the original fixed-width popup in the listing frame. No product text or state is replaced.
  if (page === "popup.html") {
    await run(
      'Object.assign(document.body.style,{margin:"auto",boxShadow:"0 18px 60px #0006",backgroundColor:"#0c0d0f"});Object.assign(document.documentElement.style,{display:"grid",width:"100vw",maxWidth:"none",maxHeight:"none",minHeight:"100vh",background:"#262c36"});true',
    );
  }
  const compact = extension === "copy-tab-urls";
  await resize(compact ? 640 : 1280, compact ? 400 : 800);
  await screenshot("screenshot.png");
  // After capture, use the shipped artwork for a text-free small promotional tile.
  await resize(440, 280);
  await run(`(async()=>{
 const image=new Image(128,128);
 image.src="data:image/png;base64,${icon.toString("base64")}";
 await image.decode();
 document.documentElement.replaceChildren(image);
 document.documentElement.style.cssText="margin:0;width:100vw;max-width:none;max-height:none;display:grid;place-items:center;height:100vh;background:radial-gradient(circle,#283444 0 38%,#202a38 38% 55%,#18212d 55% 72%,#111923 72%)";
 return true;
 })()`);
  await wait(150);
  await screenshot("promo.png");
}
