import { test } from "node:test";
import assert from "node:assert/strict";
import { isEmptyHTML, sanitizeHTML } from "../lib/sanitize.js";

process.env.IMAGEKIT_URL_ENDPOINT = "https://ik.imagekit.io/blog";
const GOOD = "https://ik.imagekit.io/blog/videos/a.mp4";

test("keeps an ImageKit embed with safe attributes only", () => {
  const html = sanitizeHTML(
    `<iframe class="ql-video" src="${GOOD}" allowfullscreen="true" srcdoc="<script>1</script>" onload="x()" allow="camera" style="position:fixed" name="n"><img src=x onerror=x()></iframe>`
  );
  assert.equal(
    html,
    `<iframe class="ql-video" src="${GOOD}" allowfullscreen="true"></iframe>`
  );
});

test("strips every other iframe", () => {
  const sources = [
    "http://ik.imagekit.io/blog/a.mp4",
    "https://ik.imagekit.io/blogevil/a.mp4",
    "https://ik.imagekit.io/blog",
    "https://ik.imagekit.io/blog/../evil/a.mp4",
    "https://ik.imagekit.io/blog/%2e%2e/evil/a.mp4",
    "https://ik.imagekit.io/blog/..%2fevil/a.mp4",
    "https://ik.imagekit.io/blog/..\\evil/a.mp4",
    "https://ik.imagekit.io.evil.com/blog/a.mp4",
    "https://ik.imagekit.io@evil.com/blog/a.mp4",
    "https://ik.imagekit.io:444/blog/a.mp4",
    "//ik.imagekit.io/blog/a.mp4",
    "/blog/a.mp4",
    "javascript:alert(1)",
    "data:text/html,x",
    "",
  ];
  for (const src of sources) {
    const html = sanitizeHTML(`<p>a</p><iframe src="${src}"></iframe>`);
    assert.equal(html, "<p>a</p>", src);
  }
  assert.equal(sanitizeHTML("<p>a</p><iframe></iframe>"), "<p>a</p>");
});

test("strips scripts and event handlers", () => {
  assert.equal(
    sanitizeHTML(`<p onclick="x()">a</p><script>x()</script>`),
    "<p>a</p>"
  );
});

test("isEmptyHTML needs text or media", () => {
  assert.equal(isEmptyHTML("<p><br></p><p>&nbsp; </p>"), true);
  assert.equal(isEmptyHTML("<p>a</p>"), false);
  assert.equal(isEmptyHTML(`<img src="/a.png">`), false);
});

test("a post can't style or imitate the page", () => {
  assert.equal(
    sanitizeHTML(
      `<p>a</p><style>body{display:none}</style><form><input><button>b</button></form>`
    ),
    "<p>a</p>b"
  );
  assert.equal(
    sanitizeHTML(
      `<p id="root" class="fixed inset-0 ql-align-center" style="position:fixed;color:red">a</p>`
    ),
    `<p class="ql-align-center" style="color: red;">a</p>`
  );
  assert.equal(sanitizeHTML(`<p class="fixed" style="top:0">a</p>`), "<p>a</p>");
});
