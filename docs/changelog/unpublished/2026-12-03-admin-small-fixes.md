---
type: fixed
impact: patch
audience: user
ref: BUG-049
---

Small Admin fixes. When a page can't load, it now says why in plain words and has a Try again
button. The menu no longer misplaces the page at one exact window width. Account Settings no
longer shows notification switches that did nothing. Starting or finishing a tournament now asks
first. The row "⋮" button is announced to screen readers.

## Dev notes

- front/: new `components/QueryErrorAlert.jsx` + `utils/queryError.js` (`queryErrorMessage`: the API's message, else "Couldn't reach the server…" with no response, else the fallback), used on every Admin and back-office page's load error. `MOBILE_NAV_BELOW = 992` shared by `BasicLayout` and `Sidebar`; `useWindowSize` updates at most once per frame. `NotificationSection` removed. `/components` gallery only in dev builds. `RowActions` trigger `aria-label="Row actions"`.
