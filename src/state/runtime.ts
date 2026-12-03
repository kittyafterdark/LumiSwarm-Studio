let fallbackRequestIdCounter = 0
let hostRequestUuid: (() => string) | undefined

function bindRequestUuid(ctx: FrontendContext): () => void {
  const uuid = ctx.uuid as { v4(): string } | undefined
  const generate = typeof uuid?.v4 === "function" ? () => uuid.v4() : undefined
  hostRequestUuid = generate
  return () => { if (hostRequestUuid === generate) hostRequestUuid = undefined }
}

function createRequestId(): string {
  if (hostRequestUuid) return hostRequestUuid()

  // Older hosts accept opaque Studio-owned identifiers, not necessarily UUIDs.
  // Do not implement a second UUID generator. Host UUIDs always win when present.
  fallbackRequestIdCounter += 1
  return `swarm-studio-${Date.now().toString(36)}-${fallbackRequestIdCounter.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`
}

function reportStudioError(scope: string, error: unknown, details?: unknown): void {
  const label = `[Swarm Studio] ${String(scope || "Error").trim() || "Error"}`
  if (error instanceof Error) {
    console.error(label, error.message, error, details ?? "")
    return
  }
  const message = String(error || "Unknown error")
  console.error(label, message, details ?? error)
}

type ModelFamily =
  | "krea"
  | "anima"
  | "illustrious"
  | "pony"
  | "sdxl"
  | "sd15"
  | "flux"
  | "sd3"
  | "chroma"
  | "qwen"
  | "hunyuan"
  | "unknown"
