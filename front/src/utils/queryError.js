/**
 * BUG-049: what to tell staff when a request fails — the API's own message, else
 * "couldn't reach" when nothing answered, else the page's friendly fallback. Never
 * axios's "Request failed with status code 500".
 */
export const queryErrorMessage = (error, fallback = "Please try again.") => {
  const fromApi = error?.response?.data?.message;
  if (fromApi) return fromApi;
  if (error && !error.response)
    return "Couldn't reach the server — check your connection and try again.";
  return fallback;
};
