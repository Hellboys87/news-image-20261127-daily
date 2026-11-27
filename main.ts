// news-image-20261127-daily — main.ts
//
// Publishes the pre-rendered front-page image for the make.fun harness.
// The program does exactly one job: take entry.png from beside this file
// and place a byte-exact copy at $MAKEFUN_OUTPUT_DIR/entry.png.
//
// It runs in the grading sandbox, so it stays within the Node standard
// library, makes no network calls, and takes no arguments. Before copying
// it checks the image really is a PNG within the competition's size
// limits, and after copying it reads the destination back and compares
// hashes, so a truncated or corrupted output can never slip through
// silently. Anything wrong aborts with a message and a non-zero exit.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Competition limits for the submitted image.
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_DIMENSION = 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function abort(reason: string): never {
  console.error(`main.ts: ${reason}`);
  process.exit(1);
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

// Resolve everything from this file's own directory, never from the
// process working directory, so the program works from any cwd.
const repoDir = dirname(fileURLToPath(import.meta.url));
const source = resolve(repoDir, "entry.png");

let image: Buffer;
try {
  image = readFileSync(source);
} catch {
  abort(`cannot read ${source}`);
}

if (image.length > MAX_FILE_BYTES) {
  abort(`entry.png is ${image.length} bytes, above the ${MAX_FILE_BYTES}-byte limit`);
}
if (image.length < 33 || !image.subarray(0, 8).equals(PNG_SIGNATURE)) {
  abort("entry.png is missing the PNG file signature");
}
if (image.toString("latin1", 12, 16) !== "IHDR") {
  abort("entry.png has no IHDR chunk in the expected position");
}
const width = image.readUInt32BE(16);
const height = image.readUInt32BE(20);
if (width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
  abort(`entry.png is ${width}x${height}px, outside the ${MAX_DIMENSION}x${MAX_DIMENSION} limit`);
}
// A PNG cut short during rendering still has a valid header, so check
// the trailer too: the file must end with a proper IEND chunk — a
// 4-byte length of 0, the ASCII chunk type "IEND", then its 4-byte CRC.
const trailer = image.subarray(image.length - 12);
if (
  trailer.readUInt32BE(0) !== 0 ||
  trailer.toString("latin1", 4, 8) !== "IEND"
) {
  abort("entry.png is missing a valid IEND trailer — the file may be truncated");
}

const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const destination = resolve(outputDir, "entry.png");
const staging = resolve(outputDir, `.entry-${process.pid}.tmp`);

try {
  mkdirSync(outputDir, { recursive: true });
  // Stage in the same directory, then rename, so the destination is
  // either the old file or the complete new one — never half-written.
  writeFileSync(staging, image);
  renameSync(staging, destination);
} catch (err) {
  rmSync(staging, { force: true });
  abort(`failed to write ${destination}: ${(err as Error).message}`);
}

let delivered: Buffer;
try {
  delivered = readFileSync(destination);
} catch {
  abort(`could not read back ${destination} after writing it`);
}
if (delivered.length !== image.length || sha256(delivered) !== sha256(image)) {
  abort("output entry.png differs from the source — copy rejected");
}

console.log(
  `entry.png published to ${destination} (${width}x${height}, ${image.length} bytes, sha256 ${sha256(image)})`,
);
