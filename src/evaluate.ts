import { extname } from "node:path";
import { Worker } from "node:worker_threads";

export type Env = Readonly<Record<string, string>>;

export const onlyPublic = (env: Readonly<Record<string, string | undefined>>): Env =>
  Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] =>
        entry[0].startsWith("NEXT_PUBLIC_") && entry[1] !== undefined,
    ),
  );

/** Where the public variables come from. Plain JSON, because it is part of the loader options. */
export interface EnvSource {
  /** The public variables Next.js had when it read next.config. */
  readonly values: Env;
  /** `env` in next.config, which Next.js puts above `process.env`. */
  readonly overrides: Env;
  /** Default: `development` with `external`, otherwise `production`. */
  readonly nodeEnv?: string;
  /**
   * Only under `next dev`: the names of the variables that existed before
   * Next.js read the `.env` files. The files are read again on every evaluation.
   */
  readonly external?: ReadonlyArray<string>;
}

export interface Job {
  readonly files: ReadonlyArray<string>;
  /** The project directory, which contains the `.env` files. */
  readonly dir: string;
  readonly overrides: Env;
  readonly nodeEnv: string;
  readonly reload: boolean;
  /** Whether to turn the exports into source code. */
  readonly serialize: boolean;
}

export type Outcome = { readonly code: string } | { readonly error: string };

export interface Evaluation {
  /** One for each file. */
  readonly outcomes: ReadonlyArray<Outcome>;
  /** Everything that was loaded, except packages. */
  readonly dependencies: ReadonlyArray<string>;
}

/**
 * Loads files that declare public variables, each evaluation in a new thread.
 *
 * A thread has its own module cache and its own `process.env`, and an exception
 * in it cannot take down `next dev`: Next.js exits when an `import()` rejects in
 * its own process.
 */
export const evaluate = (
  files: ReadonlyArray<string>,
  dir: string,
  { values, overrides, external, nodeEnv }: EnvSource,
  serialize: boolean,
): Promise<Evaluation> =>
  new Promise((resolve, reject) => {
    const reload = external !== undefined;
    const job: Job = {
      files,
      dir,
      overrides,
      nodeEnv: nodeEnv ?? (reload ? "development" : "production"),
      reload,
      serialize,
    };
    const worker = new Worker(
      // .ts in the unit tests, .mjs in dist
      new URL(`./evaluate-worker${extname(import.meta.url)}`, import.meta.url),
      {
        workerData: job,
        env: external === undefined ? values : pick(process.env, external),
        execArgv: ["ExperimentalWarning", "MODULE_TYPELESS_PACKAGE_JSON"].map(
          (warning) => `--disable-warning=${warning}`,
        ),
      },
    );
    worker.once("message", (evaluation: Evaluation) => {
      resolve(evaluation);
      void worker.terminate();
    });
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error(`${files.join(", ")} stopped its thread`)));
  });

const pick = (env: NodeJS.ProcessEnv, keys: ReadonlyArray<string>): Env =>
  Object.fromEntries(keys.flatMap((key) => (env[key] === undefined ? [] : [[key, env[key]]])));
