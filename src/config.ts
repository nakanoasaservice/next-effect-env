import { glob } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

/**
 * Validates `client()` declarations by loading the files that match `pattern`,
 * relative to the working directory. Run it after `next build` compiles.
 *
 * Without it, a variable used only by dynamic pages is first validated when
 * someone requests the page. Node.js loads the files directly, so they must not
 * use path aliases or JSX.
 *
 * @example
 * ```ts
 * // next.config.ts
 * const nextConfig: NextConfig = {
 *   compiler: {
 *     runAfterProductionCompile: () => checkClient("app/**\/*.env.ts"),
 *   },
 * };
 * ```
 */
export const checkClient = async (pattern: string | ReadonlyArray<string>): Promise<void> => {
  const files: Array<string> = [];
  for await (const file of glob(pattern, { exclude: isIgnored })) files.push(file);
  if (files.length === 0) {
    throw new Error(`checkClient: no file matches ${String(pattern)} in ${process.cwd()}`);
  }
  // Not import(): Next.js may compile this module to CommonJS along with
  // next.config.ts, which turns import(url) into a require(url) that fails.
  const require = createRequire(resolve("next.config.ts"));
  // Next.js sets this only later in the build; client() is stricter while it is set.
  const phase = process.env.NEXT_PHASE;
  process.env.NEXT_PHASE = "phase-production-build";
  const failures = files.flatMap((file) => {
    try {
      require(resolve(file));
      return [];
    } catch (error) {
      return [`${file}: ${error instanceof Error ? error.message : String(error)}`];
    }
  });
  if (phase === undefined) delete process.env.NEXT_PHASE;
  else process.env.NEXT_PHASE = phase;
  if (failures.length > 0) throw new Error(failures.join("\n"));
};

const isIgnored = (path: string) => /(^|[\\/])(node_modules|\.next)$/.test(path);
