import { readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(process.argv[2] || ".");
const names = (await readdir(root)).filter(name => /^[CG]_chapter_\d{2}_[a-z0-9_]+\.md$/i.test(name));
if (names.length !== 24) {
  console.error(`Expected 24 C/G chapter files in ${root}; found ${names.length}. Stop and inspect the source directory.`);
  process.exit(1);
}
for (const name of names) {
  execFileSync("npx", ["wrangler", "kv", "key", "put", "--binding", "BOOK_CONTENT", "--remote", name, "--path", resolve(root, name)], { stdio: "inherit" });
}
console.log(`Uploaded ${names.length} chapters to the remote BOOK_CONTENT KV namespace.`);
