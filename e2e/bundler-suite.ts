import { beforeAll, describe, expect, test } from "vite-plus/test";

import {
  build,
  clientJs,
  createApp,
  publicVars,
  serverVars,
  startAndExit,
  withServer,
} from "./harness.ts";

/** In every bundle that contains Effect. */
const effectMarker = "~effect/";

export const missing = ["DATABASE_URL: missing", "MAIL_TOKEN: missing", "MAIL_PORT: missing"];

export const bundlerSuite = (bundler: "turbopack" | "webpack") =>
  describe.concurrent(`next build --${bundler}`, () => {
    let dir: string;

    // Also the first check: server variables are not needed to build.
    beforeAll(async () => {
      dir = await createApp(bundler);
      const { code, output } = await build(dir, publicVars, [`--${bundler}`]);
      expect(code, output).toBe(0);
    });

    test("neither Effect nor a server variable name reaches the browser", async () => {
      const js = await clientJs(dir);
      expect(js).toContain("maps.example.com");
      expect(js).not.toContain(effectMarker);
      expect(js).not.toMatch(/DATABASE_URL|DB_POOL|MAIL_TOKEN|MAIL_PORT/);
    });

    test("the server refuses to start and lists every missing variable", async () => {
      const { code, output } = await startAndExit(dir, {});
      expect(code, output).toBe(1);
      for (const line of missing) expect(output).toContain(line);
      expect(output).not.toContain("Connecting to the database");
    });

    test("the server starts, and layers are built on first use", async () => {
      // NEXT_PUBLIC_ variables are absent on purpose: they were inlined.
      await withServer(dir, "start", serverVars, async ({ url, output }) => {
        const map = await fetch(`${url}/map`);
        expect(await map.text()).toContain("map: maps.example.com at zoom 10");
        expect(output()).not.toContain("Connecting to the database");

        const html = await (await fetch(url)).text();
        expect(html).toContain("db: db.example.com, pool of 10");
        expect(html).toContain("mail: port 587, token &lt;redacted&gt;");
        expect(html).not.toMatch(/hunter/);
        expect(output()).toContain("Connecting to the database");
      });
    });

    test("a Client Component cannot import a server declaration", async () => {
      const leak = await createApp(`${bundler}-leak`, {
        "app/leak/page.tsx": `"use client";
import { Db } from "../../services/db";
export default function Page() { return <p>{Db.key}</p>; }
`,
      });
      const { code, output } = await build(leak, publicVars, [`--${bundler}`]);
      expect(code).toBe(1);
      expect(output).toContain("server-only");
      expect(output).toContain("services/db.ts");
      expect(output).toContain("app/leak/page.tsx");
    });
  });
