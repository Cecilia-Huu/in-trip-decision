import test from "node:test";
import assert from "node:assert/strict";
import worker, { MAX_IMAGE_BYTES, VISION_MODEL, isAllowedOrigin, parseModelRecognition } from "../src/handler.ts";

const origin = "https://cecilia-huu.github.io";
const recognised = {
  recognized: true,
  primary: { name: "Milan Cathedral", localName: "Duomo di Milano", city: "Milan", country: "Italy", confidence: "high" },
  alternatives: [{ name: "Galleria Vittorio Emanuele II" }],
};

function envWith(response) {
  return { AI: { async run(model, input) { assert.equal(model, VISION_MODEL); return typeof response === "function" ? response(input) : response; } } };
}

function imageRequest({ file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "image/jpeg" }), requestOrigin = origin, location = "Milan, Italy" } = {}) {
  const form = new FormData();
  form.append("image", file);
  if (location !== null) form.append("optionalLocation", location);
  return new Request("https://worker.example/recognize", { method: "POST", headers: { Origin: requestOrigin }, body: form });
}

test("production and localhost origins are allowed, unrelated origins are rejected", () => {
  assert.equal(isAllowedOrigin(origin), true);
  assert.equal(isAllowedOrigin("http://localhost:5173"), true);
  assert.equal(isAllowedOrigin("http://127.0.0.1:4173"), true);
  assert.equal(isAllowedOrigin("https://example.com"), false);
});

test("OPTIONS returns a scoped CORS response", async () => {
  const response = await worker.fetch(new Request("https://worker.example/recognize", { method: "OPTIONS", headers: { Origin: origin } }), envWith({}));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  const denied = await worker.fetch(new Request("https://worker.example/recognize", { method: "OPTIONS", headers: { Origin: "https://bad.example" } }), envWith({}));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
});

test("multipart, MIME type and image size are validated before inference", async () => {
  const plain = await worker.fetch(new Request("https://worker.example/recognize", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: "{}" }), envWith({}));
  assert.equal(plain.status, 415);
  const text = await worker.fetch(imageRequest({ file: new File(["x"], "x.txt", { type: "text/plain" }) }), envWith({}));
  assert.equal(text.status, 415);
  const huge = await worker.fetch(imageRequest({ file: new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], "huge.jpg", { type: "image/jpeg" }) }), envWith({}));
  assert.equal(huge.status, 413);
});

test("successful inference sends a data URL and returns canonical JSON", async () => {
  const response = await worker.fetch(imageRequest(), envWith((input) => {
    assert.match(input.image, /^data:image\/jpeg;base64,/);
    assert.match(input.messages[1].content, /Milan, Italy/);
    assert.match(input.messages[0].content, /visible evidence first/i);
    return { response: JSON.stringify(recognised) };
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), recognised);
});

test("unrecognised images stay unrecognised", async () => {
  const response = await worker.fetch(imageRequest(), envWith({ response: '{"recognized":false,"primary":null,"alternatives":[]}' }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { recognized: false, primary: null, alternatives: [] });
});

test("model fences are tolerated but malformed output is never forwarded", () => {
  assert.deepEqual(parseModelRecognition({ response: `\`\`\`json\n${JSON.stringify(recognised)}\n\`\`\`` }), recognised);
  assert.equal(parseModelRecognition({ response: "Milan Cathedral, probably." }), null);
  assert.equal(parseModelRecognition({ response: '{"recognized":true,"primary":{"name":"X","confidence":"97%"},"alternatives":[]}' }), null);
});

test("invalid model output and inference errors return recoverable service errors", async () => {
  const invalid = await worker.fetch(imageRequest(), envWith({ response: "not json" }));
  assert.equal(invalid.status, 502);
  assert.deepEqual(await invalid.json(), { error: "INVALID_MODEL_RESPONSE" });
  const failed = await worker.fetch(imageRequest(), { AI: { async run() { throw new Error("upstream unavailable"); } } });
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), { error: "VISION_INFERENCE_FAILED" });
});

test("alternatives are capped, deduplicated and do not invent confidence values", () => {
  const parsed = parseModelRecognition({ response: JSON.stringify({ ...recognised, alternatives: [
    { name: "Milan Cathedral", localName: "Duomo di Milano" },
    { name: "Galleria Vittorio Emanuele II" },
    { name: "Sforza Castle" },
  ] }) });
  assert.deepEqual(parsed.alternatives, [{ name: "Galleria Vittorio Emanuele II" }]);
});
