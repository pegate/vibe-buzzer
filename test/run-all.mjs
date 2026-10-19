// Her test grubuna AYRI sunucu acar: bir testin turu digerinin sonucunu bozmaz.
// Canli 3000 portuna dokunmaz. npm test ile kullanilir.
import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const suites = ["sim.mjs", "hardening.mjs", "choice.mjs"];
const root = fileURLToPath(new URL("../", import.meta.url));
async function run(suite) {
  const port = randomInt(24000, 42000);
  const url = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    PORT: String(port),
    HOST_PIN: "4826",
    URL: url,
  };
  const server = spawn(process.execPath, ["server.js"], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  server.stdout.on("data", (x) => {
    output += x.toString();
  });
  server.stderr.on("data", (x) => {
    output += x.toString();
  });
  try {
    let online = false;
    for (let i = 0; i < 45; i++) {
      if (server.exitCode !== null) break;
      try {
        const r = await fetch(url + "/health", {
          signal: AbortSignal.timeout(500),
        });
        if (r.ok) {
          online = true;
          break;
        }
      } catch {}
      await sleep(100);
    }
    if (!online) throw new Error("Test sunucusu baslamadi: " + output);
    console.log(`\n=== ${suite} (${url}) ===`);
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["test/" + suite], {
        cwd: root,
        env,
        stdio: "inherit",
      });
      child.once("error", reject);
      child.once("exit", (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`${suite}: testler basarisiz (${code})`)),
      );
    });
  } finally {
    server.kill("SIGTERM");
    await sleep(120);
    if (server.exitCode === null) server.kill("SIGKILL");
  }
}
for (const suite of suites) await run(suite);
console.log("\nTum test gruplari basariyla tamamlandi.");
