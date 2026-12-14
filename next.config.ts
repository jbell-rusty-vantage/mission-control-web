import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@belllabs/mission-control-react", "@belllabs/mission-control-transport"],
  poweredByHeader: false,
};

export default config;
