import { cp, rm, stat } from "node:fs/promises";
import { build } from "esbuild";

const outdir = "dist";

await rm(outdir, { recursive: true, force: true });

await build({
  entryPoints: { index: "src/index.ts", cli: "src/cli/index.ts" },
  outdir,
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  sourcemap: true,
  packages: "bundle",
  external: ["better-sqlite3", "@node-rs/argon2"],
  define: {
    "process.env.AIO_BUILD_VERSION": JSON.stringify(process.env.AIO_BUILD_VERSION ?? ""),
  },
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

await cp("drizzle", `${outdir}/drizzle`, { recursive: true });

const webDist = "../web/dist";
const hasWeb = await stat(webDist).then(
  (s) => s.isDirectory(),
  () => false,
);
if (hasWeb) {
  await cp(webDist, `${outdir}/public`, { recursive: true });
} else {
  console.warn("apps/web/dist not found, building server without UI");
}
