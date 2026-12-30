import { matchesGlob, relative, sep } from "node:path";

import type { Plugin, ResolvedConfig, ViteDevServer } from "vite";

import { check } from "./check.ts";
import { type Env, type EnvSource, evaluate, onlyPublic } from "./evaluate.ts";
import { provideValues } from "./loader.ts";
import type { Options } from "./options.ts";

export type { Options as NextEffectEnvOptions } from "./options.ts";

/**
 * Does for vinext what `withEnv` does for Next.js: lets `publicEnv()` declarations
 * leave out `process.env.NEXT_PUBLIC_…`, and validates all of them during a build.
 *
 * Node.js loads the files directly, so they must not use path aliases or JSX.
 *
 * @example
 * ```ts
 * // vite.config.ts
 * export default defineConfig({
 *   plugins: [nextEffectEnv({ inline: "**\/*.env.ts" }), vinext()],
 * });
 * ```
 */
export const nextEffectEnv = ({ files = "**/*.env.ts", inline }: Options = {}): Plugin => {
  let root: string;
  let source: EnvSource;
  let checked: Promise<void> | undefined;
  let server: ViteDevServer | undefined;
  /** For each file that an inlined declaration imports: those declarations. */
  const importers = new Map<string, Set<string>>();

  return {
    name: "next-effect-env",
    enforce: "pre",
    // One instance for all environments of a build, so that the check runs once.
    sharedDuringBuild: true,
    // vinext reads the .env files in its `config` hook. Vite starts over with a new
    // plugin when one of them changes.
    configResolved(config) {
      root = config.root;
      source = {
        values: { ...onlyPublic(process.env), ...defined(config) },
        overrides: {},
        nodeEnv: config.isProduction ? "production" : "development",
      };
    },
    // The inlined module no longer imports those files, so Vite would not connect a
    // change in one of them with the module. Report it as a change of the declaration.
    configureServer(devServer) {
      server = devServer;
      server.watcher.on("all", (_event, file) => {
        const declarations = importers.get(file.replaceAll(sep, "/")) ?? [];
        for (const path of declarations) devServer.watcher.emit("change", path);
      });
    },
    async buildStart() {
      if (this.environment.mode === "build") await (checked ??= check(files, root, source));
    },
    async transform(code, id) {
      const [path = id] = id.split("?");
      const name = relative(root, path);
      if (path.includes("/node_modules/") || !matchesGlob(name, files)) return;
      if (inline === undefined || !matchesGlob(name, inline)) {
        const valueOf = (key: string) => JSON.stringify(source.values[key]) ?? "undefined";
        return { code: provideValues(code, valueOf), map: null };
      }
      const { outcomes, dependencies } = await evaluate([path], root, source, true);
      for (const dependency of dependencies) {
        const file = dependency.replaceAll(sep, "/"); // as Vite writes it
        if (file === path) continue;
        importers.set(file, (importers.get(file) ?? new Set()).add(path));
        if (server === undefined) this.addWatchFile(file);
        else server.watcher.add(file);
      }
      const [outcome] = outcomes;
      if (outcome === undefined || "error" in outcome) return this.error(outcome?.error ?? name);
      return { code: outcome.code, map: null };
    },
  };
};

/** The public variables that vinext tells Vite to replace. They include `env` in next.config. */
const defined = ({ define = {} }: ResolvedConfig): Env =>
  onlyPublic(
    Object.fromEntries(
      Object.entries(define).flatMap(([expression, json]) => {
        const key = /^process\.env\.(\w+)$/.exec(expression)?.[1];
        const value = key?.startsWith("NEXT_PUBLIC_") ? parse(json) : undefined;
        return key !== undefined && typeof value === "string" ? [[key, value]] : [];
      }),
    ),
  );

const parse = (json: unknown): unknown => {
  try {
    return typeof json === "string" ? JSON.parse(json) : json;
  } catch {
    return undefined;
  }
};
