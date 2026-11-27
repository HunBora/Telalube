const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "public");

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const publicFiles = fs
  .readdirSync(rootDir)
  .filter(
    (name) =>
      name.endsWith(".html") ||
      ["app.js", "lang.js", "telalube-client.js", "style.css"].includes(name)
  );

for (const file of publicFiles) {
  fs.copyFileSync(path.join(rootDir, file), path.join(outDir, file));
}

console.log(`Built public/ with ${publicFiles.length} frontend files.`);
