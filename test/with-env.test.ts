import { join } from "node:path";

import type { NextConfig } from "next";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";

import { withEnv } from "../src/config.ts";
import loader, { type LoaderContext, type LoaderOptions } from "../src/loader.ts";

const projectDir = join(import.meta.dirname, "fixtures");
const metadata = { projectDir, distDir: ".next" };

const afterCompile = (config: NextConfig) => config.compiler?.runAfterProductionCompile?.(metadata);

const load = (options: LoaderOptions, code: string, name = "values.env.ts") => {
  const cacheable = vi.fn();
  const result = new Promise<string | undefined>((resolve, reject) => {
    const context: LoaderContext = {
      resourcePath: join(projectDir, name),
      rootContext: projectDir,
      async: () => (error, output) => (error === null ? resolve(output) : reject(error)),
      cacheable,
      fs: { readFile: (_, callback) => callback() },
      addDependency: () => {},
      addMissingDependency: () => {},
      getOptions: () => options,
    };
    loader.call(context, code);
  });
  return { result, cacheable };
};

describe("withEnv", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("keeps the configuration it wraps", async () => {
    const calls: Array<string> = [];
    const rule = { loaders: ["x"] };
    const config = withEnv(
      {
        reactStrictMode: true,
        turbopack: { root: "/", rules: { "*.svg": rule } },
        webpack: (c) => ({ ...c, wrapped: true }),
        compiler: {
          removeConsole: true,
          runAfterProductionCompile: async () => void calls.push("mine"),
        },
      },
      { files: "values.env.ts" },
    );
    expect(config).toMatchObject({
      reactStrictMode: true,
      turbopack: { root: "/", rules: { "*.svg": rule, "values.env.ts": {} } },
      compiler: { removeConsole: true },
    });
    const webpackConfig = { module: { rules: [] as Array<unknown> } };
    const result = config.webpack?.(webpackConfig, { dir: projectDir } as never);
    expect(result).toMatchObject({ wrapped: true });
    expect(webpackConfig.module.rules).toHaveLength(1);

    await expect(afterCompile(config)).rejects.toThrow("NEXT_PUBLIC_URL: missing");
    expect(calls).toEqual(["mine"]);
  });

  test("validates the files after compiling", async () => {
    vi.stubEnv("NEXT_PUBLIC_URL", "https://a.example");
    await afterCompile(withEnv({}, { files: "values.*.ts" }));
    await afterCompile(withEnv({}, { files: "option.env.ts" })); // not inlined, so any value will do
  });

  test("fails when nothing matches, instead of checking nothing", async () => {
    await expect(afterCompile(withEnv({}, { files: "*.none.ts" }))).rejects.toThrow(
      "no file matches *.none.ts",
    );
  });

  test("passes only public variables to the bundler", () => {
    vi.stubEnv("DATABASE_URL", "hunter2");
    const config = withEnv({ env: { SECRET: "hunter3", NEXT_PUBLIC_A: "a" } }, { inline: "x" });
    expect(JSON.stringify(config.turbopack)).toContain(`"overrides":{"NEXT_PUBLIC_A":"a"}`);
    expect(JSON.stringify(config.turbopack)).not.toMatch(/hunter/);
  });
});

describe("loader", () => {
  const source = { values: { NEXT_PUBLIC_URL: "https://a.example" }, overrides: {} };

  test("replaces a file that matches `inline`, and does not cache it", async () => {
    const { result, cacheable } = load({ source, inline: "**/*.env.ts" }, "ignored");
    expect(await result).toContain(`"NEXT_PUBLIC_URL": new URL("https://a.example/")`);
    expect(cacheable).toHaveBeenCalledWith(false);
  });

  test("fails with the problems of the file", async () => {
    const { result } = load({ source: { ...source, values: {} }, inline: "*.env.ts" }, "ignored");
    await expect(result).rejects.toThrow("NEXT_PUBLIC_URL: missing");
  });

  test("gives any other file its values, on the first line", async () => {
    const code = "publicEnv({\n  NEXT_PUBLIC_A: x,\n  NEXT_PUBLIC_B: y, // NEXT_PUBLIC_A\n});";
    const output = await load({ source, inline: "other/*.env.ts" }, code).result;
    expect(output).toMatch(/^globalThis.*NEXT_PUBLIC_A: process\.env\.NEXT_PUBLIC_A, NEXT_PUB/);
    expect(output?.match(/process\.env/g)).toHaveLength(2);
    expect(output?.endsWith(code)).toBe(true);
    expect(output?.split("\n")).toHaveLength(4);
  });

  test("keeps a directive first, and leaves files without public variables alone", async () => {
    const code = `"use client";\npublicEnv({ NEXT_PUBLIC_A: x });`;
    expect(await load({ source }, code).result).toMatch(/^"use client";globalThis/);
    expect(await load({ source }, "export {};").result).toBe("export {};");
  });
});
