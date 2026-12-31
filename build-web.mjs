import { copyFile, mkdir } from "node:fs/promises";

const webDirectory = new URL("../www/", import.meta.url);
await mkdir(webDirectory, { recursive: true });

for (const filename of ["index.html", "style.css", "app.js"]) {
  await copyFile(new URL(`../${filename}`, import.meta.url), new URL(filename, webDirectory));
}
