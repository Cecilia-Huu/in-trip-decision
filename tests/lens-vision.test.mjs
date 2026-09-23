import test from "node:test";
import assert from "node:assert/strict";
import {
  LensVisionError,
  buildLensLocationContext,
  matchVisionCandidate,
  normalizeLensWorkerUrl,
  parseVisionRecognition,
  requestLandmarkRecognition,
  scaledImageSize,
  validateLensImage,
} from "../app/lens-vision.ts";

const valid = {
  recognized: true,
  primary: { name: "Milan Cathedral", localName: "Duomo di Milano", city: "Milan", country: "Italy", confidence: "high" },
  alternatives: [{ name: "Galleria Vittorio Emanuele II" }],
};

test("Vision responses are strictly validated before UI use", () => {
  assert.deepEqual(parseVisionRecognition(valid), valid);
  assert.deepEqual(parseVisionRecognition({ recognized: false, primary: null, alternatives: [] }), { recognized: false, primary: null, alternatives: [] });
  assert.equal(parseVisionRecognition({ ...valid, primary: { ...valid.primary, confidence: "97%" } }), null);
  assert.equal(parseVisionRecognition({ ...valid, alternatives: [{ name: "A" }, { name: "B" }, { name: "C" }] }), null);
  assert.equal(parseVisionRecognition({ recognized: false, primary: valid.primary, alternatives: [] }), null);
});

test("Vision candidates only enter an existing local guide when aliases match", () => {
  assert.equal(matchVisionCandidate(valid.primary), "milanCathedral");
  assert.equal(matchVisionCandidate({ name: "Sagrada Família" }), "sagradaFamilia");
  assert.equal(matchVisionCandidate({ name: "Pantheon, Paris" }), null);
});

test("Image validation rejects non-images and oversized source files", () => {
  assert.doesNotThrow(() => validateLensImage({ type: "image/heic", size: 4_000_000 }));
  assert.throws(() => validateLensImage({ type: "text/plain", size: 100 }), (error) => error instanceof LensVisionError && error.code === "not-image");
  assert.throws(() => validateLensImage({ type: "image/jpeg", size: 26 * 1024 * 1024 }), (error) => error instanceof LensVisionError && error.code === "source-too-large");
});

test("Compression geometry preserves aspect ratio within 1600px", () => {
  assert.deepEqual(scaledImageSize(4032, 3024), { width: 1600, height: 1200 });
  assert.deepEqual(scaledImageSize(900, 1200), { width: 900, height: 1200 });
});

test("Worker endpoint and optional location stay explicit", () => {
  assert.equal(normalizeLensWorkerUrl(undefined), null);
  assert.equal(normalizeLensWorkerUrl("https://lens.example.workers.dev"), "https://lens.example.workers.dev/recognize");
  assert.equal(normalizeLensWorkerUrl("https://lens.example.workers.dev/custom"), "https://lens.example.workers.dev/custom");
  assert.equal(normalizeLensWorkerUrl("http://not-local.example"), null);
  assert.equal(buildLensLocationContext("  Brera, Milan "), "Brera, Milan");
  assert.equal(buildLensLocationContext("", { latitude: 45.46421, longitude: 9.19001 }), "45.464, 9.190");
  assert.equal(buildLensLocationContext(), null);
});

test("Recognition request uses multipart and rejects invalid service JSON", async () => {
  const good = await requestLandmarkRecognition({
    endpoint: "https://lens.example/recognize",
    image: new Blob(["image"], { type: "image/jpeg" }),
    optionalLocation: "Milan, Italy",
    fetcher: async (url, init) => {
      assert.equal(url, "https://lens.example/recognize");
      assert.equal(init.method, "POST");
      assert.equal(init.body.get("optionalLocation"), "Milan, Italy");
      assert.equal(init.body.get("image").type, "image/jpeg");
      return Response.json(valid);
    },
  });
  assert.deepEqual(good, valid);
  await assert.rejects(requestLandmarkRecognition({
    endpoint: "https://lens.example/recognize",
    image: new Blob(["image"], { type: "image/jpeg" }),
    fetcher: async () => Response.json({ answer: "probably Milan" }),
  }), (error) => error instanceof LensVisionError && error.code === "invalid-response");
});

test("Missing endpoint and network errors keep the manual fallback available", async () => {
  await assert.rejects(requestLandmarkRecognition({ endpoint: null, image: new Blob(["x"], { type: "image/jpeg" }) }), (error) => error instanceof LensVisionError && error.code === "not-configured");
  await assert.rejects(requestLandmarkRecognition({ endpoint: "https://lens.example/recognize", image: new Blob(["x"], { type: "image/jpeg" }), fetcher: async () => { throw new TypeError("offline"); } }), (error) => error instanceof LensVisionError && error.code === "network");
});
