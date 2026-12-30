export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { bootCheck } = await import("@nakanoaas/next-effect-env/server");
    await bootCheck(() => import("./runtime"));
  }
}
