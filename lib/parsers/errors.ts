export type ParseErrorCode = "UNSUPPORTED_TYPE" | "FILE_TOO_LARGE" | "EMPTY_FILE" | "UNREADABLE" | "UNRECOGNISED" | "PARSE_FAILED" | "EXTRACTION_FAILED" | "DUPLICATE_FILE" | "DUPLICATE_STATEMENT" | "VALIDATION" | "INTERNAL";

export class ParseError extends Error {
  code: ParseErrorCode;
  hint?: string;
  constructor(code: ParseErrorCode, message: string, hint?: string) {
    super(message);
    this.code = code;
    this.hint = hint;
  }
}
