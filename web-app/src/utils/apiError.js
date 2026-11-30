/**
 * The API's reason for a failed request, in its own words (BUG-027): its
 * `message`, or — when a validator refused the request ("Validation failed") —
 * the first field's message from `errors[]`. undefined when it sent neither.
 */
export const apiErrorMessage = (err) => {
  const body = err?.response?.data;
  const fieldMessage = Array.isArray(body?.errors)
    ? body.errors.find((e) => e?.message)?.message
    : undefined;
  if (fieldMessage && (body.code === "VALIDATION_FAILED" || body.message === "Validation failed")) {
    return fieldMessage;
  }
  return body?.message || fieldMessage;
};
