// Browser builds resolve "@nakanoaas/next-effect-env/server" to this file (see
// `exports` in package.json). Next.js rejects "server-only" there and prints the
// import trace.
// It resolves the specifier itself, so the package is not a dependency.
import "server-only";

export const serverEnv = undefined as never;
export const bootCheck = undefined as never;
