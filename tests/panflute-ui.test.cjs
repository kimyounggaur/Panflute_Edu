const assert = require("assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

function expectIncludes(snippet, description) {
  assert(
    html.includes(snippet),
    `Expected index.html to include ${description}: ${snippet}`
  );
}

const pipeCount = (html.match(/\{ no:\d+/g) || []).length;
assert.strictEqual(pipeCount, 22, "The 22-note panflute pipe set should remain intact.");

expectIncludes("pipeVisualStyle(pipe, index, pipes.length)", "per-pipe visual shaping");
expectIncludes("pipe-band pipe-band-back", "dark binding backing layer");
expectIncludes("pipe-band pipe-band-weave", "green woven band layer");
expectIncludes("pipe-band pipe-band-front", "lower binding shadow layer");
expectIncludes(".pipe-shaft::after", "bamboo grain and seam detail");
expectIncludes("radial-gradient(ellipse at 50% 55%", "open elliptical mouth shading");
expectIncludes("repeating-linear-gradient(55deg", "diagonal lace crossing in one direction");
expectIncludes("repeating-linear-gradient(125deg", "diagonal lace crossing in the other direction");
