#!/usr/bin/env node
// Проверка, что в сайтовой сборке лежит именно site-вариант, а не случайно
// скопированный build:vk со старой версией/чужим service worker.
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "..", "neobrain", "services", "web", "src", "public", "games", "ocean-2048");
const build = JSON.parse(fs.readFileSync(path.join(dir, "build.json"), "utf8"));
if (build.platform !== "site") throw new Error(`build.json: platform=${build.platform}, expected site`);
if (!build.version || typeof build.version !== "string") throw new Error("build.json: version отсутствует");

const jsFiles = fs.readdirSync(path.join(dir, "js")).filter((f) => f.endsWith(".js"));
const modules = jsFiles.filter((f) => f !== "vk-bridge.min.js");
if (build.jsModules !== modules.length) {
  throw new Error(`build.json: jsModules=${build.jsModules}, на диске ${modules.length}`);
}

const sw = fs.readFileSync(path.join(dir, "sw.js"), "utf8");
const cache = /const CACHE = '([^']+)'/.exec(sw);
if (!cache || !/^ocean-2048-v\d+$/.test(cache[1])) {
  throw new Error("sw.js: не найден валидный CACHE ocean-2048-vN");
}
if (cache[1] !== "ocean-2048-v25") {
  throw new Error(`sw.js: CACHE=${cache[1]}, expected ocean-2048-v25`);
}

console.log(`OK: site build ${build.version}, ${modules.length} модулей, ${cache[1]}`);
