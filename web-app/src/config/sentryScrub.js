/**
 * BUG-046: keep link tokens out of Sentry. A player's booking, game, clip, TV board,
 * stream-setup, team-invite and Open Play pages are opened by a link whose path IS
 * the credential, and the API calls they make carry it too. Every URL Sentry keeps —
 * the page, transactions, spans, breadcrumbs, replays, error text — goes through
 * here: the token becomes `:token`, and the query string and fragment are dropped
 * (Google's sign-in `code`, signed-upload signatures).
 *
 * The same file is in front/src/config and web-app/src/config — keep them in step.
 */

/** Page routes whose first segment after the prefix is a link token or code. */
const PAGE_TOKEN =
  /(\/(?:book|booking|session|clip|board|court|stream|team-invite|payment-sandbox|open-play)\/)(?!host(?:[/?#"'\s]|$))[^/?#\s"']+/g;

/** API route families where any segment can be a credential (same as the API's scrubUrl). */
const API_LINK_PATH =
  /\/api\/v1\/(?:public|player|pair|app|webhooks|auth\/google|oauth)(?:\/[^?#\s"']*)?/g;

/** A route's own words are lower-case ("check-in", "move-options"); a token never is. */
const isRouteWord = (segment) =>
  /^[a-z][a-z-]*$/.test(segment) && segment.length < 20;

const scrubApiPath = (path) =>
  path
    .split("/")
    .map((segment, i) =>
      i < 4 || !segment || isRouteWord(segment) ? segment : ":token",
    )
    .join("/");

/** Tokens in any text (an error message, a span description): paths only. */
export const scrubText = (text) =>
  typeof text === "string"
    ? text.replace(API_LINK_PATH, scrubApiPath).replace(PAGE_TOKEN, "$1:token")
    : text;

/** A URL (absolute or a path): no query, no fragment, no tokens. */
export const scrubUrl = (url) =>
  typeof url === "string" ? scrubText(url.split(/[?#]/)[0]) : url;

const URL_KEYS = [
  "url",
  "from",
  "to",
  "http.url",
  "url.full",
  "http.target",
  "url.path",
];

const scrubData = (data) => {
  if (!data || typeof data !== "object") return data;
  const out = { ...data };
  for (const [key, value] of Object.entries(out)) {
    if (typeof value !== "string") continue;
    out[key] = URL_KEYS.includes(key) ? scrubUrl(value) : scrubText(value);
  }
  return out;
};

export const scrubBreadcrumb = (breadcrumb) => {
  if (!breadcrumb) return breadcrumb;
  return {
    ...breadcrumb,
    message: scrubText(breadcrumb.message),
    data: scrubData(breadcrumb.data),
  };
};

/** An error, transaction or replay event, in place-safe copy form. */
export const scrubEvent = (event) => {
  if (!event) return event;
  const out = { ...event };
  if (out.request) {
    const headers = out.request.headers
      ? { ...out.request.headers }
      : undefined;
    if (headers) {
      for (const name of Object.keys(headers)) {
        if (/^referer$/i.test(name)) headers[name] = scrubUrl(headers[name]);
      }
    }
    out.request = {
      ...out.request,
      url: scrubUrl(out.request.url),
      query_string: undefined,
      ...(headers ? { headers } : {}),
    };
  }
  if (out.transaction) out.transaction = scrubUrl(out.transaction);
  if (out.message) out.message = scrubText(out.message);
  if (out.exception?.values) {
    out.exception = {
      ...out.exception,
      values: out.exception.values.map((value) => ({
        ...value,
        value: scrubText(value.value),
      })),
    };
  }
  if (Array.isArray(out.breadcrumbs))
    out.breadcrumbs = out.breadcrumbs.map(scrubBreadcrumb);
  if (Array.isArray(out.spans)) {
    out.spans = out.spans.map((span) => ({
      ...span,
      description: scrubText(span.description),
      data: scrubData(span.data),
    }));
  }
  if (out.contexts?.trace?.data) {
    out.contexts = {
      ...out.contexts,
      trace: {
        ...out.contexts.trace,
        data: scrubData(out.contexts.trace.data),
      },
    };
  }
  if (Array.isArray(out.urls)) out.urls = out.urls.map(scrubUrl); // replay_event
  return out;
};

/**
 * Session Replay's own records: the breadcrumbs and network / navigation spans it
 * stores alongside the (masked) page. DOM snapshots are left alone.
 */
export const scrubRecordingEvent = (event) => {
  const payload = event?.data?.payload;
  if (!payload || !["breadcrumb", "performanceSpan"].includes(event.data.tag))
    return event;
  return {
    ...event,
    data: {
      ...event.data,
      payload: {
        ...payload,
        message: scrubText(payload.message),
        description: scrubText(payload.description),
        data: scrubData(payload.data),
      },
    },
  };
};
