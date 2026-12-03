/**
 * Generate RS256 keys and set JWT_PRIVATE_KEY + JWKS on a Convex deployment.
 *
 * Usage:
 *   node scripts/set-convex-auth-jwt.mjs --prod    (default deployed backend)
 *   node scripts/set-convex-auth-jwt.mjs --dev     (personal dev deployment, matches convex dev)
 *
 * Requires: `npx convex` logged in (`npx convex dev` links the project once).
 */
import { spawnSync } from "child_process";
import { exportJWK, exportPKCS8, generateKeyPair } from "jose";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const deploymentArgs = process.argv.includes("--dev")
  ? ["--deployment", "dev"]
  : ["--prod"];

const deploymentLabel =
  deploymentArgs.includes("dev") && deploymentArgs.includes("--deployment")
    ? "development (deployment: dev)"
    : "production";

const keys = await generateKeyPair("RS256");
const JWT_PRIVATE_KEY = (await exportPKCS8(keys.privateKey))
  .trimEnd()
  .replace(/\n/g, " ");
const publicKey = await exportJWK(keys.publicKey);
const JWKS = JSON.stringify({ keys: [{ use: "sig", ...publicKey }] });

const dir = mkdtempSync(join(tmpdir(), "convex-jwt-"));
const privPath = join(dir, "jwt");
const jwksPath = join(dir, "jwks");
try {
  writeFileSync(privPath, JWT_PRIVATE_KEY, "utf8");
  writeFileSync(jwksPath, JWKS, "utf8");
  for (const [name, file] of [
    ["JWT_PRIVATE_KEY", privPath],
    ["JWKS", jwksPath],
  ]) {
    const r = spawnSync(
      "npx",
      ["convex", "env", "set", name, "--from-file", file, ...deploymentArgs],
      { stdio: "inherit", shell: true, cwd: process.cwd() },
    );
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  console.log(
    `Set JWT_PRIVATE_KEY and JWKS on Convex ${deploymentLabel}. Sign-in should work within a minute.`,
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
