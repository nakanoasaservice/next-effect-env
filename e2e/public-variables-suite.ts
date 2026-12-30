import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, test } from "vite-plus/test";

import {
  build,
  clientJs,
  createApp,
  pageJs,
  publicVars,
  serverVars,
  until,
  withServer,
} from "./harness.ts";

const envFile = "app/map/map.env.ts";

const nextConfig = (options: string) => ({
  "next.config.ts": `import { withEnv } from "@nakanoaas/next-effect-env/config";
export default withEnv({}, ${options});
`,
});

const declare = (url: string, zoom: string) => ({
  [envFile]: `import { Config } from "effect";
import { publicEnv } from "@nakanoaas/next-effect-env";
export const env = publicEnv({
  NEXT_PUBLIC_MAP_URL: ${url},
  NEXT_PUBLIC_MAP_ZOOM: ${zoom},
});
`,
});
const mixed = declare("[process.env.NEXT_PUBLIC_MAP_URL, Config.URL()]", "Config.Int()");

const saveZoom = (dir: string, name: string, zoom: string, comment = "") =>
  writeFile(join(dir, name), `NEXT_PUBLIC_MAP_ZOOM=${zoom}\n${comment}`);

const map = async (url: string) => {
  const response = await fetch(`${url}/map`);
  return /map: [^<]*/.exec(await response.text())?.[0] ?? response.status;
};

export const publicVariablesSuite = (bundler: "turbopack" | "webpack") => {
  const args = [`--${bundler}`];
  const app = (name: string, files: Record<string, string>) =>
    createApp(`${bundler}-${name}`, files);

  describe.concurrent(`public variables, ${bundler}`, () => {
    const modes = [
      ["inlined", `{ inline: "**/*.env.ts" }`],
      ["validated in the browser", "{}"],
    ] as const;

    describe.concurrent.each(modes)("%s", (mode, options) => {
      const inlined = mode === "inlined";

      test("a build uses the current values, with or without process.env", async () => {
        const dir = await app(`values-${inlined}`, { ...nextConfig(options), ...mixed });
        // Twice in the same directory: both bundlers keep a cache.
        for (const zoom of ["5", "6"]) {
          const env = { ...publicVars, NEXT_PUBLIC_MAP_ZOOM: zoom };
          const { code, output } = await build(dir, env, args);
          expect(code, output).toBe(0);
          expect((await clientJs(dir)).includes("~effect/")).toBe(!inlined);
          await withServer(dir, "start", serverVars, async ({ url }) => {
            expect(await map(url)).toBe(`map: maps.example.com at zoom ${zoom}`);
          });
        }
      });

      // The only page that uses the variables is dynamic, so prerendering never sees them.
      test("an invalid value fails the build", async () => {
        const dir = await app(`invalid-${inlined}`, nextConfig(options));
        const { code, output } = await build(dir, { NEXT_PUBLIC_MAP_ZOOM: "x" }, args);
        expect(code).toBe(1);
        expect(output).toContain("app/map/map.env.ts");
        expect(output).toContain("NEXT_PUBLIC_MAP_URL: missing");
        expect(output).toContain("NEXT_PUBLIC_MAP_ZOOM: Expected");
      });

      test("a value taken from another variable fails the build", async () => {
        const dir = await app(`mismatch-${inlined}`, {
          ...nextConfig(options),
          ...declare("[process.env.NEXT_PUBLIC_OTHER_URL, Config.URL()]", "Config.succeed(1)"),
        });
        const env = { ...publicVars, NEXT_PUBLIC_OTHER_URL: "https://other.example.com" };
        const { code, output } = await build(dir, env, args);
        expect(code).toBe(1);
        expect(output).toContain("the value passed is not process.env.NEXT_PUBLIC_MAP_URL");
      });

      test("next dev follows the .env files, and recovers from an invalid value", async () => {
        const dir = await app(`dev-${inlined}`, { ...nextConfig(options), ...mixed });
        await saveZoom(dir, ".env", "1");
        const env = { ...publicVars, ...serverVars };
        await withServer(dir, "dev", env, ({ url }) => follow(dir, url), args);
      });

      const follow = async (dir: string, url: string) => {
        const steps = [
          [".env", "2"],
          [".env.local", "3"],
          [".env.local", "x"],
          [".env.local", "4"],
        ] as const;
        for (const [name, zoom] of steps) {
          const expected = zoom === "x" ? 500 : `map: maps.example.com at zoom ${zoom}`;
          const rendered = async () => (await map(url)) === expected;
          await saveZoom(dir, name, zoom);
          if (inlined && zoom !== "x") {
            await until(async () => inlinedZoom(await pageJs(url, "/map")) === zoom);
          }
          // Next.js 16.5 with Turbopack sometimes goes on rendering the old value on
          // the server, without this library too. It notices a later save.
          let saves = 1;
          while (!(await until(rendered, 4_000).catch(() => false))) {
            expect(saves).toBeLessThan(6);
            await saveZoom(dir, name, zoom, `# save ${++saves}`);
          }
        }
      };
    });

    test("next dev does not miss a save while it evaluates the previous one", async () => {
      const dir = await app("saves", {});
      await saveZoom(dir, ".env", "1");
      const env = { ...publicVars, ...serverVars };
      await withServer(
        dir,
        "dev",
        env,
        async ({ url }) => {
          const shows = (zoom: string) =>
            until(async () => inlinedZoom(await pageJs(url, "/map")) === zoom);
          await shows("1");
          for (const delay of [60, 100, 140, 180, 220]) {
            await saveZoom(dir, ".env", "2");
            await new Promise((resolve) => setTimeout(resolve, delay));
            await saveZoom(dir, ".env", `${delay}`);
            await shows(`${delay}`);
          }
        },
        args,
      );
    });

    test("a build notices a change in a file that a declaration imports", async () => {
      const dir = await app("import", {
        [envFile]: `import { Config } from "effect";
import { publicEnv } from "@nakanoaas/next-effect-env";
import { zoom } from "./zoom.mjs";
export const env = publicEnv({
  NEXT_PUBLIC_MAP_URL: Config.URL(),
  NEXT_PUBLIC_MAP_ZOOM: Config.Int().pipe(Config.withDefault(zoom)),
});
`,
      });
      for (const zoom of ["5", "6"]) {
        await writeFile(join(dir, "app/map/zoom.mjs"), `export const zoom = ${zoom};\n`);
        const { code, output } = await build(dir, publicVars, args);
        expect(code, output).toBe(0);
        expect(inlinedZoom(await clientJs(dir))).toBe(zoom);
      }
    });

    test("an inlined file cannot leak a server variable", async () => {
      const dir = await app("secret", {
        "app/map/map.env.ts": `import { Config } from "effect";
import { publicEnv } from "@nakanoaas/next-effect-env";
export const env = {
  ...publicEnv({ NEXT_PUBLIC_MAP_URL: Config.URL() }),
  NEXT_PUBLIC_MAP_ZOOM: String(process.env.DATABASE_URL),
};
`,
      });
      const { code, output } = await build(dir, { ...publicVars, ...serverVars }, args);
      expect(code, output).toBe(0);
      expect(await clientJs(dir)).not.toContain("hunter");
      await withServer(dir, "start", serverVars, async ({ url }) => {
        expect(await map(url)).toBe("map: maps.example.com at zoom undefined");
      });
    });

    test("a value that cannot be inlined fails the build", async () => {
      const dir = await app("option", declare("Config.URL()", "Config.option(Config.Int())"));
      const { code, output } = await build(dir, publicVars, args);
      expect(code).toBe(1);
      expect(output).toContain("env.NEXT_PUBLIC_MAP_ZOOM cannot be inlined");
    });

    test("without withEnv, declarations that name process.env work", async () => {
      const dir = await app("plain", {
        "next.config.ts": "export default {};\n",
        ...declare(
          "[process.env.NEXT_PUBLIC_MAP_URL, Config.URL()]",
          "[process.env.NEXT_PUBLIC_MAP_ZOOM, Config.Int()]",
        ),
      });
      const { code, output } = await build(dir, { ...publicVars, NEXT_PUBLIC_MAP_ZOOM: "7" }, args);
      expect(code, output).toBe(0);
      await withServer(dir, "start", serverVars, async ({ url }) => {
        expect(await map(url)).toBe("map: maps.example.com at zoom 7");
      });
    });

    test("without withEnv, others fail and say what to do", async () => {
      const dir = await app("forgotten", {
        "next.config.ts": "export default {};\n",
        "app/map/page.tsx": `import { Map } from "./map";
export default function Page() { return <Map />; }
`,
      });
      const { code, output } = await build(dir, publicVars, args);
      expect(code).toBe(1);
      expect(output).toContain("NEXT_PUBLIC_MAP_URL: wrap next.config with withEnv()");
    });
  });
};

const inlinedZoom = (js: string) => /NEXT_PUBLIC_MAP_ZOOM[\\"]*: ?(\w+)/.exec(js)?.[1];
