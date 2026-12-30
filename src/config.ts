import { createRequire } from "node:module";
import { matchesGlob, relative } from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

import { check } from "./check.ts";
import { type EnvSource, onlyPublic } from "./evaluate.ts";
import type { LoaderOptions } from "./loader.ts";
import type { Options } from "./options.ts";

export type { Options as WithEnvOptions } from "./options.ts";

/**
 * Lets `publicEnv()` declarations leave out `process.env.NEXT_PUBLIC_…`, and
 * validates all of them during `next build`.
 *
 * Node.js loads the files directly, so they must not use path aliases or JSX.
 *
 * @example
 * ```ts
 * // next.config.ts
 * export default withEnv(nextConfig, { inline: "**\/*.env.ts" });
 * ```
 */
export const withEnv = (
  config: NextConfig,
  { files = "**/*.env.ts", inline }: Options = {},
): NextConfig => {
  const source = envSource(config.env);
  const options: LoaderOptions = { source, ...(inline === undefined ? {} : { inline }) };
  const loader = { loader: fileURLToPath(new URL("./loader.mjs", import.meta.url)), options };
  return {
    ...config,
    turbopack: {
      ...config.turbopack,
      rules: { ...config.turbopack?.rules, [files]: { loaders: [loader as never] } },
    },
    webpack: (webpackConfig, context) => {
      webpackConfig.module.rules.push({
        test: (path: string) => matchesGlob(relative(context.dir, path), files),
        exclude: /node_modules/,
        enforce: "pre",
        use: [loader],
      });
      return config.webpack?.(webpackConfig, context) ?? webpackConfig;
    },
    compiler: {
      ...config.compiler,
      runAfterProductionCompile: async (metadata) => {
        await config.compiler?.runAfterProductionCompile?.(metadata);
        await check(files, metadata.projectDir, source);
      },
    },
  };
};

const envSource = (overrides: NextConfig["env"]): EnvSource => {
  const source = { values: onlyPublic(process.env), overrides: onlyPublic(overrides ?? {}) };
  if (process.env.NODE_ENV !== "development") return source;
  // The instance that Next.js uses. It remembers the environment it started from.
  const next = createRequire(import.meta.url).resolve("next/package.json");
  const { initialEnv }: { initialEnv?: object } = createRequire(next)("@next/env");
  return { ...source, external: Object.keys(initialEnv ?? process.env) };
};
