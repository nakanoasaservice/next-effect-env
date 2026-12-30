import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";

import { missing } from "./bundler-suite.ts";
import { example, publicVars, run, serve, serverVars, until } from "./harness.ts";

const repository = join(import.meta.dirname, "..");
const exec = promisify(execFile);

/**
 * Outside the workspace, because the workspace replaces Vite with Vite+. The
 * apps are folders in here, so they share its node_modules. It has no `next`.
 */
let home: string;

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "next-effect-env-vinext-"));
  await cp(join(repository, "e2e/vinext/package.json"), join(home, "package.json"));
  // Not npm, which only runs here with the exact Node.js version of `devEngines`.
  await exec("pnpm", ["pack", "--pack-destination", home], { cwd: repository });
  const tarball = (await readdir(home)).find((name) => name.endsWith(".tgz"));
  const flags = ["--ignore-scripts", "--no-audit", "--no-fund"];
  await exec("npm", ["install", ...flags, `./${tarball}`], { cwd: home });
});

afterAll(() => rm(home, { recursive: true, force: true }));

const viteConfig = (options: string) => ({
  "vite.config.ts": `import { nextEffectEnv } from "@nakanoaas/next-effect-env/vite";
import vinext from "vinext";
import { defineConfig } from "vite";
export default defineConfig({ plugins: [nextEffectEnv(${options}), vinext()] });
`,
});
const inline = viteConfig(`{ inline: "**/*.env.ts" }`);

const createApp = async (name: string, files: Record<string, string>) => {
  const dir = join(home, name);
  for (const entry of ["app", "services", "instrumentation.ts", "runtime.ts", "tsconfig.json"]) {
    await cp(join(example, entry), join(dir, entry), { recursive: true });
  }
  const all = { "package.json": `{ "private": true, "type": "module" }`, ...files };
  for (const [path, content] of Object.entries(all)) {
    await mkdir(join(dir, path, ".."), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  return dir;
};

const vite = () => join(home, "node_modules/vite/bin/vite.js");
const build = (dir: string, env: Record<string, string>) => run(dir, [vite(), "build"], env);
const start = () => [join(home, "node_modules/vinext/dist/cli.js"), "start", "--port", "0"];
const dev = () => [vite(), "dev", "--port", "0"];

const map = async (url: string) => {
  const response = await fetch(`${url}/map`);
  return /map: [^<]*/.exec(await response.text())?.[0] ?? response.status;
};
const at = (zoom: string) => `map: maps.example.com at zoom ${zoom}`;

const clientJs = async (dir: string) => {
  const root = join(dir, "dist/client");
  const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith(".js"));
  return (await Promise.all(files.map((file) => readFile(join(root, file), "utf8")))).join("\n");
};

const shows = async (url: string, expected: string | number) => {
  let last: unknown;
  const matches = async () => (last = await map(url).catch(String)) === expected;
  await until(matches).catch(() => {
    throw new Error(`expected ${expected}, the page shows ${String(last)}`);
  });
};

const saveZoom = (dir: string, name: string, zoom: string) =>
  writeFile(join(dir, name), `NEXT_PUBLIC_MAP_ZOOM=${zoom}\n`);

describe.concurrent("vinext", () => {
  describe.concurrent.each([
    ["inlined", inline],
    ["validated in the browser", viteConfig("")],
  ] as const)("%s", (mode, config) => {
    const inlined = mode === "inlined";

    test("a build uses the current values", async () => {
      const dir = await createApp(`values-${inlined}`, config);
      for (const zoom of ["5", "6"]) {
        const built = await build(dir, { ...publicVars, NEXT_PUBLIC_MAP_ZOOM: zoom });
        expect(built.code, built.output).toBe(0);
        expect((await clientJs(dir)).includes("~effect/")).toBe(!inlined);
        await serve(dir, start(), serverVars, async ({ url }) => {
          expect(await map(url)).toBe(at(zoom));
        });
      }
    });

    test("an invalid value fails the build, even in a file that nothing imports", async () => {
      const dir = await createApp(`invalid-${inlined}`, {
        ...config,
        "app/unused.env.ts": `import { Config } from "effect";
import { publicEnv } from "@nakanoaas/next-effect-env";
export const env = publicEnv({ NEXT_PUBLIC_UNUSED: Config.String() });
`,
      });
      const { code, output } = await build(dir, { NEXT_PUBLIC_MAP_ZOOM: "x" });
      expect(code).not.toBe(0);
      expect(output).toContain("app/map/map.env.ts");
      expect(output).toContain("NEXT_PUBLIC_MAP_URL: missing");
      expect(output).toContain("NEXT_PUBLIC_MAP_ZOOM: Expected");
      expect(output).toContain("NEXT_PUBLIC_UNUSED: missing");
    });

    test("vite dev follows the .env files, and recovers from an invalid value", async () => {
      const dir = await createApp(`dev-${inlined}`, config);
      await saveZoom(dir, ".env", "1");
      // On Linux vinext misses a file that is new, without this plugin too.
      await writeFile(join(dir, ".env.local"), "");
      await serve(dir, dev(), { ...publicVars, ...serverVars }, async ({ url }) => {
        await shows(url, at("1"));
        for (const [name, zoom] of [
          [".env", "2"],
          [".env.local", "3"],
          [".env.local", "x"],
          [".env.local", "4"],
        ] as const) {
          await saveZoom(dir, name, zoom);
          await shows(url, zoom === "x" ? 500 : at(zoom));
        }
      });
    });
  });

  test("vite dev follows a file that a declaration imports", async () => {
    const dir = await createApp("import", {
      ...inline,
      "app/map/zoom.mjs": "export const zoom = 1;\n",
      "app/map/map.env.ts": `import { Config } from "effect";
import { publicEnv } from "@nakanoaas/next-effect-env";
import { zoom } from "./zoom.mjs";
export const env = publicEnv({
  NEXT_PUBLIC_MAP_URL: Config.URL(),
  NEXT_PUBLIC_MAP_ZOOM: Config.Int().pipe(Config.withDefault(zoom)),
});
`,
    });
    await serve(dir, dev(), { ...publicVars, ...serverVars }, async ({ url }) => {
      await shows(url, at("1"));
      for (const zoom of ["2", "3"]) {
        await writeFile(join(dir, "app/map/zoom.mjs"), `export const zoom = ${zoom};\n`);
        await shows(url, at(zoom));
        await until(async () => {
          const js = await (await fetch(`${url}/app/map/map.env.ts`)).text();
          return js.includes(`"NEXT_PUBLIC_MAP_ZOOM": ${zoom}`);
        });
      }
    });
  });

  test("`env` in next.config wins, and an inlined file cannot leak a server variable", async () => {
    const dir = await createApp("config", {
      ...inline,
      "next.config.ts": `export default { env: { NEXT_PUBLIC_MAP_URL: "https://config.example.com" } };\n`,
      "app/map/map.env.ts": `import { Config } from "effect";
import { publicEnv } from "@nakanoaas/next-effect-env";
export const env = {
  ...publicEnv({ NEXT_PUBLIC_MAP_URL: Config.URL() }),
  NEXT_PUBLIC_MAP_ZOOM: String(process.env.DATABASE_URL),
};
`,
    });
    const { code, output } = await build(dir, { ...publicVars, ...serverVars });
    expect(code, output).toBe(0);
    expect(await clientJs(dir)).not.toContain("hunter");
    await serve(dir, start(), serverVars, async ({ url }) => {
      expect(await map(url)).toBe("map: config.example.com at zoom undefined");
    });
  });

  // vinext calls register() for the first request, not when the server starts.
  test("the first request stops the server and lists every missing variable", async () => {
    const dir = await createApp("boot", inline);
    const built = await build(dir, publicVars);
    expect(built.code, built.output).toBe(0);
    await serve(dir, start(), {}, async ({ url, output, exit }) => {
      await expect(fetch(url)).rejects.toThrow();
      expect(await exit).toBe(1);
      for (const line of missing) expect(output()).toContain(line);
    });
  });

  // Nothing can exit there. With an older workerd, only the first request got an answer.
  test("Cloudflare Workers answers every request with a 500", async () => {
    const dir = await createApp("workers", {
      "vite.config.ts": `import { cloudflare } from "@cloudflare/vite-plugin";
import { nextEffectEnv } from "@nakanoaas/next-effect-env/vite";
import vinext from "vinext";
import { defineConfig } from "vite";
const viteEnvironment = { name: "rsc", childEnvironments: ["ssr"] };
export default defineConfig({
  plugins: [nextEffectEnv({ inline: "**/*.env.ts" }), vinext(), cloudflare({ viteEnvironment })],
});
`,
      "cloudflare.config.ts": `import { defineConfig, defineWorker } from "cf/config";
export default defineConfig({
  worker: defineWorker({
    name: "next-effect-env-e2e",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-10-27",
    compatibilityFlags: ["nodejs_compat"],
  }),
});
`,
    });
    const built = await build(dir, publicVars);
    expect(built.code, built.output).toBe(0);
    await serve(dir, [vite(), "preview", "--port", "0"], {}, async ({ url, output }) => {
      for (let request = 0; request < 3; request++) {
        const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
        expect(response.status).toBe(500);
      }
      for (const line of missing) expect(output()).toContain(line);
    });
  });

  test("a Client Component cannot import a server declaration", async () => {
    const dir = await createApp("leak", {
      ...inline,
      "app/leak/page.tsx": `"use client";
import { serverEnv } from "@nakanoaas/next-effect-env/server";
export default function Page() { return <p>{String(serverEnv)}</p>; }
`,
    });
    const { code, output } = await build(dir, publicVars);
    expect(code).not.toBe(0);
    expect(output).toContain("server-only");
  });
});
