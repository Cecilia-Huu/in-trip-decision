import { findLandmark, type LandmarkId } from "./mock-data.ts";

export const LENS_MAX_SOURCE_BYTES = 25 * 1024 * 1024;
export const LENS_MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const LENS_MAX_DIMENSION = 1600;

export type VisionConfidence = "high" | "medium" | "low";

export type VisionCandidate = {
  name: string;
  localName?: string;
  city?: string;
  country?: string;
};

export type VisionRecognition = {
  recognized: boolean;
  primary: (VisionCandidate & { confidence: VisionConfidence }) | null;
  alternatives: VisionCandidate[];
};

export type LensVisionErrorCode =
  | "not-configured"
  | "not-image"
  | "source-too-large"
  | "decode-failed"
  | "compressed-too-large"
  | "network"
  | "timeout"
  | "service"
  | "invalid-response";

export class LensVisionError extends Error {
  code: LensVisionErrorCode;

  constructor(code: LensVisionErrorCode, message: string = code) {
    super(message);
    this.name = "LensVisionError";
    this.code = code;
  }
}

function optionalString(value: unknown, maxLength = 120) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") return null;
  const normalized = value.trim().slice(0, maxLength);
  return normalized || undefined;
}

function parseCandidate(value: unknown): VisionCandidate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const name = optionalString(candidate.name);
  const localName = optionalString(candidate.localName);
  const city = optionalString(candidate.city);
  const country = optionalString(candidate.country);
  if (typeof name !== "string" || localName === null || city === null || country === null) return null;
  return { name, ...(localName ? { localName } : {}), ...(city ? { city } : {}), ...(country ? { country } : {}) };
}

export function parseVisionRecognition(value: unknown): VisionRecognition | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result = value as Record<string, unknown>;
  if (typeof result.recognized !== "boolean" || !Array.isArray(result.alternatives) || result.alternatives.length > 2) return null;
  const alternatives = result.alternatives.map(parseCandidate);
  if (alternatives.some((candidate) => candidate === null)) return null;

  if (!result.recognized) {
    if (result.primary !== null) return null;
    return { recognized: false, primary: null, alternatives: [] };
  }

  const primary = parseCandidate(result.primary);
  if (!primary || !result.primary || typeof result.primary !== "object") return null;
  const confidence = (result.primary as Record<string, unknown>).confidence;
  if (confidence !== "high" && confidence !== "medium" && confidence !== "low") return null;
  return { recognized: true, primary: { ...primary, confidence }, alternatives: alternatives as VisionCandidate[] };
}

export function matchVisionCandidate(candidate: VisionCandidate | null): LandmarkId | null {
  if (!candidate) return null;
  for (const value of [candidate.localName, candidate.name]) {
    if (!value) continue;
    const match = findLandmark(value);
    if (match) return match.id;
  }
  return null;
}

export function candidateLocation(candidate: VisionCandidate) {
  return [candidate.city, candidate.country].filter(Boolean).join(" · ");
}

export function validateLensImage(file: Pick<Blob, "size" | "type">) {
  if (!file.type.toLocaleLowerCase().startsWith("image/")) throw new LensVisionError("not-image");
  if (file.size <= 0 || file.size > LENS_MAX_SOURCE_BYTES) throw new LensVisionError("source-too-large");
}

export function scaledImageSize(width: number, height: number, maxDimension = LENS_MAX_DIMENSION) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new LensVisionError("decode-failed");
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose: () => void;
};

async function decodeImage(file: Blob): Promise<DecodedImage> {
  if (typeof globalThis.createImageBitmap === "function") {
    try {
      const bitmap = await globalThis.createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, dispose: () => bitmap.close() };
    } catch {
      // Safari and some image formats need the HTMLImageElement fallback below.
    }
  }
  if (typeof Image === "undefined" || typeof URL === "undefined") throw new LensVisionError("decode-failed");
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new LensVisionError("decode-failed"));
      image.src = objectUrl;
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, dispose: () => URL.revokeObjectURL(objectUrl) };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error instanceof LensVisionError ? error : new LensVisionError("decode-failed");
  }
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new LensVisionError("decode-failed")), "image/jpeg", quality);
  });
}

export async function compressLensImage(file: File) {
  validateLensImage(file);
  const decoded = await decodeImage(file);
  try {
    const attempts = [
      { maxDimension: 1600, quality: 0.82 },
      { maxDimension: 1440, quality: 0.78 },
      { maxDimension: 1280, quality: 0.75 },
    ];
    let lastBlob: Blob | null = null;
    for (const attempt of attempts) {
      const size = scaledImageSize(decoded.width, decoded.height, attempt.maxDimension);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new LensVisionError("decode-failed");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, size.width, size.height);
      context.drawImage(decoded.source, 0, 0, size.width, size.height);
      lastBlob = await canvasBlob(canvas, attempt.quality);
      if (lastBlob.size <= LENS_MAX_UPLOAD_BYTES) {
        const stem = file.name.replace(/\.[^.]+$/, "") || "landmark";
        return new File([lastBlob], `${stem}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
      }
    }
    throw new LensVisionError("compressed-too-large", String(lastBlob?.size ?? 0));
  } finally {
    decoded.dispose();
  }
}

export function normalizeLensWorkerUrl(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) return null;
    if (url.pathname === "/" || url.pathname === "") url.pathname = "/recognize";
    return url.toString();
  } catch {
    return null;
  }
}

export function buildLensLocationContext(
  label?: string,
  coordinates?: { latitude: number; longitude: number },
) {
  const readable = label?.trim();
  if (readable) return readable.slice(0, 240);
  if (!coordinates || !Number.isFinite(coordinates.latitude) || !Number.isFinite(coordinates.longitude)) return null;
  return `${coordinates.latitude.toFixed(3)}, ${coordinates.longitude.toFixed(3)}`;
}

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export async function requestLandmarkRecognition({
  endpoint,
  image,
  optionalLocation,
  signal,
  fetcher = globalThis.fetch,
}: {
  endpoint: string | null;
  image: Blob;
  optionalLocation?: string | null;
  signal?: AbortSignal;
  fetcher?: FetchLike;
}) {
  if (!endpoint) throw new LensVisionError("not-configured");
  const form = new FormData();
  form.append("image", image, "landmark.jpg");
  if (optionalLocation) form.append("optionalLocation", optionalLocation.slice(0, 300));
  let response: Response;
  try {
    response = await fetcher(endpoint, { method: "POST", body: form, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new LensVisionError("timeout");
    throw new LensVisionError("network");
  }
  let body: unknown;
  try { body = await response.json(); } catch { throw new LensVisionError("invalid-response"); }
  if (!response.ok) {
    const code = body && typeof body === "object" && "error" in body ? String((body as { error?: unknown }).error ?? "") : "";
    throw new LensVisionError(response.status === 408 || response.status === 504 ? "timeout" : "service", code);
  }
  const parsed = parseVisionRecognition(body);
  if (!parsed) throw new LensVisionError("invalid-response");
  return parsed;
}
