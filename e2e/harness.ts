import { type ChildProcess, spawn } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

export const example = join(import.meta.dirname, "../examples/nextjs");
const next = join(example, "node_modules/next/dist/bin/next");

export type Env = Record<string, string>;

export const publicVars: Env = { NEXT_PUBLIC_MAP_URL: "https://maps.example.com" };
export const serverVars: Env = {
  DATABASE_URL: "postgres://user:hunter2@db.example.com/app",
  MAIL_TOKEN: "hunter3",
  MAIL_PORT: "587",
};

/** Copies the example into its own directory, with `files` added or replaced. */
export const createApp = async (name: string, files: Record<string, string> = {}) => {
  const dir = join(example, ".e2e", name);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (const entry of await readdir(example)) {
    if (["node_modules", ".next", ".e2e"].includes(entry) || /^\.env(\.local)?$/.test(entry)) {
      continue;
    }
    await cp(join(example, entry), join(dir, entry), { recursive: true });
  }
  await symlink(join(example, "node_modules"), join(dir, "node_modules"));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(dir, path, ".."), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  return dir;
};

const launch = (dir: string, command: ReadonlyArray<string>, env: Env) => {
  const child = spawn(process.execPath, command, {
    cwd: dir,
    // Nothing else is inherited, so no variable on this machine can hide a problem.
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      NEXT_TELEMETRY_DISABLED: "1",
      ...env,
    } as unknown as NodeJS.ProcessEnv,
  });
  const run = { child, output: "", exit: exited(child) };
  child.stdout.on("data", (chunk) => (run.output += String(chunk)));
  child.stderr.on("data", (chunk) => (run.output += String(chunk)));
  return run;
};

const exited = (child: ChildProcess) =>
  new Promise<number | null>((resolve) => child.once("close", resolve));

/** Runs a script with Node.js until it exits. */
export const run = async (dir: string, command: ReadonlyArray<string>, env: Env) => {
  const process = launch(dir, command, env);
  return { code: await process.exit, output: process.output };
};

export const build = (dir: string, env: Env, args: ReadonlyArray<string> = []) =>
  run(dir, [next, "build", ...args], env);

interface Server {
  readonly url: string;
  readonly output: () => string;
  /** The exit code, once the server stops by itself. */
  readonly exit: Promise<number | null>;
}
type Use<A> = (server: Server) => Promise<A>;

/** Starts a server on a free port, runs `use`, and always stops the server. */
export const withServer = <A>(
  dir: string,
  command: "start" | "dev",
  env: Env,
  use: Use<A>,
  args: ReadonlyArray<string> = [],
): Promise<A> => serve(dir, [next, command, "--port", "0", ...args], env, use);

export const serve = async <A>(
  dir: string,
  command: ReadonlyArray<string>,
  env: Env,
  use: Use<A>,
): Promise<A> => {
  const run = launch(dir, command, env);
  try {
    const port = await until(() => {
      if (run.child.exitCode !== null) throw new Error(`exited early:\n${run.output}`);
      // Vite colors the port on its own.
      const output = stripVTControlCharacters(run.output);
      return /http:\/\/(?:localhost|0\.0\.0\.0):(\d+)/.exec(output)?.[1];
    });
    const { exit } = run;
    return await use({ url: `http://localhost:${port}`, output: () => run.output, exit });
  } catch (error) {
    throw new Error(`${String(error)}\n${stripVTControlCharacters(run.output)}`, { cause: error });
  } finally {
    run.child.kill();
    await run.exit;
  }
};

/** Starts a server that is expected to give up by itself. */
export const startAndExit = async (dir: string, env: Env) => {
  const run = launch(dir, [next, "start", "--port", "0"], env);
  const timer = setTimeout(() => run.child.kill(), 20_000);
  const code = await run.exit;
  clearTimeout(timer);
  return { code, output: run.output };
};

export const until = async <A>(
  poll: () => A | undefined | false | Promise<A | undefined | false>,
  ms = 20_000,
): Promise<A> => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const value = await poll();
    if (value !== undefined && value !== false) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("timed out");
};

/** All built JavaScript that a browser can download. */
export const clientJs = async (dir: string) => {
  const root = join(dir, ".next/static");
  const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith(".js"));
  return (await Promise.all(files.map((file) => readFile(join(root, file), "utf8")))).join("\n");
};

/** The JavaScript that a page loads from a running server. */
export const pageJs = async (url: string, path: string) => {
  const html = await (await fetch(`${url}${path}`)).text();
  // Not only <script> elements: webpack names the chunk of a page in the RSC payload.
  const chunks = new Set(html.match(/static\/chunks\/[^"\\]+?\.js/g));
  return (
    await Promise.all(
      [...chunks].map(async (chunk) => (await fetch(`${url}/_next/${chunk}`)).text()),
    )
  ).join("\n");
};
