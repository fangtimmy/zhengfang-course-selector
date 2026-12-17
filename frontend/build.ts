import { build } from "vite";
import config from "../vite.config";

const check = Bun.argv.includes("--check");
await build({
  ...config,
  configFile: false,
  base: "./",
  build: { ...config.build, write: !check, minify: !check },
});
