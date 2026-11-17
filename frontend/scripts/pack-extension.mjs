// Packs ../extension into public/jarvis-extension.zip so the app can offer it as a download.
// Runs before every build (npm "prebuild"). Uses Python's zipfile because the server has no `zip`.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, "../../extension");
const out = path.resolve(here, "../public/jarvis-extension.zip");
const py = `
import os, sys, zipfile
src, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(src):
        for f in sorted(files):
            p = os.path.join(root, f)
            z.write(p, os.path.join("jarvis-extension", os.path.relpath(p, src)))
print("packed", out)
`;
execFileSync("python3", ["-I", "-c", py, src, out], { stdio: "inherit" });
