// M7 (admin): errors the admin's own client code throws. The English `message` stays (tests, logs, callers outside
// the admin provider); the screens show `common.clientErrors.<code>` in the admin language instead (adminErrorText).
// Server-authored messages are NOT covered here: they carry no code the screens could map and stay as sent.
export type AdminClientErrorCode =
  | "recordChanged" | "dataRestricted" | "invalidResponse" | "saveFailed" | "notAcknowledged"
  | "filterInvalid" | "catalogRestricted" | "dataUnavailable"
  | "dashboardRestricted" | "dashboardUnavailable" | "dashboardPartial"
  | "seoSaveFailed" | "seoNotAcknowledged"
  | "uploadType" | "uploadSize" | "sessionExpired" | "uploadFailed";

export type AdminClientErrorValues = Record<string, string | number>;

export class AdminClientError extends Error {
  readonly code: AdminClientErrorCode;
  readonly values: AdminClientErrorValues;
  constructor(code: AdminClientErrorCode, message: string, values: AdminClientErrorValues = {}) {
    super(message);
    this.name = "AdminClientError";
    this.code = code;
    this.values = values;
  }
}

export type AdminErrorTranslate = (key: string, values?: AdminClientErrorValues) => string;

/** The admin-language text of an error from the admin's own client code; any other Error keeps its message as sent. */
export function adminErrorText(error: unknown, t: AdminErrorTranslate, fallback = ""): string {
  if (error instanceof AdminClientError) return t(error.code, error.values);
  return error instanceof Error ? error.message : fallback;
}
