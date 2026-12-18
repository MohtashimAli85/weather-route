import type { Place, PlanRequest, PlanResponse } from "@/lib/types";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function send(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === "AbortError") throw caught;
    throw new ApiError("Could not reach the server. Is the backend running?", 0);
  }
}

async function ensureOk(response: Response): Promise<void> {
  if (response.ok) return;
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const error = (body as { error?: unknown } | null)?.error;
  if (typeof error === "string") {
    throw new ApiError(error, response.status);
  }
  throw new ApiError(`Request failed with status ${response.status}`, response.status);
}

export async function fetchPlan(request: PlanRequest, signal?: AbortSignal): Promise<PlanResponse> {
  const response = await send(`${API_BASE}/api/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  await ensureOk(response);
  return (await response.json()) as PlanResponse;
}

export async function searchPlaces(q: string, signal?: AbortSignal): Promise<Place[]> {
  const response = await send(`${API_BASE}/api/geocode?` + new URLSearchParams({ q }), { signal });
  await ensureOk(response);
  const body = (await response.json()) as { results: Place[] };
  return body.results;
}
