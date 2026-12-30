import { glob } from "node:fs/promises";
import { resolve } from "node:path";

import { type EnvSource, evaluate } from "./evaluate.ts";

/**
 * Validates the files without the bundler. Otherwise a variable used only by
 * dynamic pages is first validated when someone requests the page.
 */
export const check = async (pattern: string, dir: string, source: EnvSource): Promise<void> => {
  const files: Array<string> = [];
  for await (const file of glob(pattern, { cwd: dir, exclude: isIgnored })) files.push(file);
  if (files.length === 0) throw new Error(`next-effect-env: no file matches ${pattern} in ${dir}`);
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
