import { glob } from "node:fs/promises";
import { createRequire } from "node:module";
import { matchesGlob, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

import { type Env, type EnvSource, evaluate } from "./evaluate.ts";
import type { LoaderOptions } from "./loader.ts";

export interface WithEnvOptions {
  /** The files that declare public variables. Default: `**\/*.env.ts` */
  readonly files?: string;
  /**
   * Which of those files to replace with their values when they are bundled, so
   * that the browser downloads neither Effect nor the declarations. Their
   * exports must be plain values.
   */
  readonly inline?: string;
}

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
  { files = "**/*.env.ts", inline }: WithEnvOptions = {},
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

/**
 * Validates the files without the bundler. Otherwise a variable used only by
 * dynamic pages is first validated when someone requests the page.
 */
const check = async (pattern: string, dir: string, source: EnvSource): Promise<void> => {
  const files: Array<string> = [];
  for await (const file of glob(pattern, { cwd: dir, exclude: isIgnored })) files.push(file);
  if (files.length === 0) throw new Error(`withEnv: no file matches ${pattern} in ${dir}`);
  const { outcomes } = await evaluate(
    files.map((file) => resolve(dir, file)),
    dir,
    source,
    false,
  );
  const failures = outcomes.flatMap((outcome, i) =>
    "error" in outcome ? [`${files[i]}: ${outcome.error}`] : [],
  );
  if (failures.length > 0) throw new Error(failures.join("\n"));
};

/** Dependencies, build output and anything else hidden. */
const isIgnored = (path: string) => /(^|[\\/])(node_modules|\.[^\\/]*)$/.test(path);

const envSource = (overrides: NextConfig["env"]): EnvSource => {
  const source = { values: onlyPublic(process.env), overrides: onlyPublic(overrides ?? {}) };
  if (process.env.NODE_ENV !== "development") return source;
  // The instance that Next.js uses. It remembers the environment it started from.
  const next = createRequire(import.meta.url).resolve("next/package.json");
  const { initialEnv }: { initialEnv?: object } = createRequire(next)("@next/env");
  return { ...source, external: Object.keys(initialEnv ?? process.env) };
};

const onlyPublic = (env: Record<string, string | undefined>): Env =>
  Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] =>
        entry[0].startsWith("NEXT_PUBLIC_") && entry[1] !== undefined,
    ),
  );
