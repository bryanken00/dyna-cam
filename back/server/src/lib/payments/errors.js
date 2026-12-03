/**
 * PLAN-012: the error every payment client throws (Xendit, TLPE, Billeroo), so
 * callers check one class. `transient` = the provider couldn't be reached or failed
 * on its side, worth trying again; otherwise it refused (a wrong key, a bad request).
 */
export class PaymentError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, code?: string|null, transient?: boolean }} [details]
   */
  constructor(message, { status = 0, code = null, transient = false } = {}) {
    super(message);
    this.name = "PaymentError";
    this.status = status;
    this.code = code;
    this.transient = transient;
  }
}

/** A fetch reply → `{ text, json }`: its raw body, and the JSON (null when it isn't JSON). */
export const readBody = async (res) => {
  const text = await res.text();
  try {
    return { text, json: text ? JSON.parse(text) : null };
  } catch {
    return { text, json: null };
  }
};

/** A fetch reply → its JSON body, or null when it isn't JSON. */
export const readJson = async (res) => (await readBody(res)).json;
