import esbuild from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";

await esbuild.build({
  entryPoints: {
    background: "src/background.ts",
    popup: "src/popup.ts",
  },
  bundle: true,
  minifyWhitespace: true,
  outdir: "dist",
  format: "iife",
  target: "es2022",
  platform: "browser",
  charset: "utf8",
  legalComments: "none",
  logLevel: "info",
});

mkdirSync("dist/icons", { recursive: true });
copyFileSync("manifest.json", "dist/manifest.json");
copyFileSync("src/popup.html", "dist/popup.html");
for (const size of [16, 48, 128]) {
  copyFileSync(`icons/icon${size}.png`, `dist/icons/icon${size}.png`);
}
