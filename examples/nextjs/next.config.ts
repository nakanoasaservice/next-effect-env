import type { NextConfig } from "next";
import { withEnv } from "@nakanoaas/next-effect-env/config";

const nextConfig: NextConfig = {};

export default withEnv(nextConfig, { inline: "**/*.env.ts" });
