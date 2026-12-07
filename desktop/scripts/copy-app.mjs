// Copies the offline (browser-engine) build of the frontend into desktop/app/.
// Build it first: cd frontend && npm run build:preview
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..", "..", "frontend", "dist-preview", "cami-preview.html");
if (!existsSync(src)) {
  console.error(`Missing ${src}. Run "npm run build:preview" in frontend/ first.`);
  process.exit(1);
}
const outDir = join(here, "..", "app");
mkdirSync(outDir, { recursive: true });
copyFileSync(src, join(outDir, "index.html"));
console.log("Copied offline build to desktop/app/index.html");
