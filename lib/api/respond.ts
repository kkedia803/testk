import { ParseError, type ParseErrorCode } from "../parsers/errors";

const STATUS: Record<ParseErrorCode, number> = {
  UNSUPPORTED_TYPE: 415, FILE_TOO_LARGE: 413, EMPTY_FILE: 422, UNREADABLE: 422, UNRECOGNISED: 422, PARSE_FAILED: 422, EXTRACTION_FAILED: 502, DUPLICATE_FILE: 409, DUPLICATE_STATEMENT: 409, VALIDATION: 400, INTERNAL: 500,
};

export function ok<T>(data: T, init?: number): Response {
  return Response.json({ ok: true, data }, { status: init ?? 200 });
}

export function fail(code: ParseErrorCode, message: string, hint?: string, details?: unknown): Response {
  return Response.json({ ok: false, error: { code, message, hint, details } }, { status: STATUS[code] });
}

export function fromError(e: unknown, reqId: string): Response {
  if (e instanceof ParseError) return fail(e.code, e.message, e.hint);
  console.error(`[${reqId}]`, e);
  return fail("INTERNAL", "Something went wrong on the server.", `Reference ${reqId}`);
}

export const reqId = () => Math.random().toString(36).slice(2, 10);
