import type { NextConfig } from "next";
import { checkClient } from "next-effect-env/config";

const nextConfig: NextConfig = {
  compiler: {
    runAfterProductionCompile: () => checkClient("app/**/*.env.ts"),
  },
};

export default nextConfig;
