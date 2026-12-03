# Competitor review · Dink On Cam

> **Created:** 2026-12-03 · **Source:** [dinkoncam.com](https://dinkoncam.com/), as published on 2026-12-03 · **Slides:** [competitor-dink-on-cam.pptx](competitor-dink-on-cam.pptx)

## In one line

Dink On Cam is a court-camera recording service, live at four pickleball venues in Luzon.
DGSports comes in two editions:

- the **standalone** edition, which matches their walk-up recording;
- the **platform**, which adds booking, payments and community on top.

We match them on ease and on the package, and we lead on product. They lead only on how many
venues they can name, and on a check that the player is on site.

## Who they are

- **What they sell.** "A smart video recording solution designed for pickleball facilities." Their pitch: "Smart court cameras that turn every pickleball game into shareable highlights — straight to your phone."
- **Who buys it.** Facilities. Players are the users. The site is a sales page that ends in "Get a quote".
- **Where they are.** Luzon, Philippines ("Trusted by facilities across Luzon").
- **Venues named on their site:**
  - The Pickle Tower, Parañaque
  - Prestige, Baliwag
  - Prodeck, Antipolo
  - The Dink Loft, Marikina
  - one more marked "coming soon"
- **Business model.** A down payment plus a monthly subscription, with maintenance and support "while your subscription is active". No prices are published.

## Our two editions

| | **DGSports standalone** (`standalone` branch, [CR-053](change-requests/CR-053-standalone-court-qr/request.md)) | **DGSports platform** (`main`) |
| --- | --- | --- |
| For | A venue that takes walk-ins | A venue that runs bookings, payments and community on one system |
| Install | One machine at the venue: API, Admin and recorder box. A Windows installer is available | Hosted, multi-company, with a recorder box at each venue |
| How a game starts | The court's QR sign → game time and email → Start game | Book (signed in with Google) → "I'm at the court — start recording" |
| Admin | Dashboard, Venues, Sessions | The full Admin portal plus our back office |

Both editions come with the same package: installation, subscription and support. **Big Pickle**
is live today.

## How a recording starts

| Dink On Cam | DGSports standalone | DGSports platform |
| --- | --- | --- |
| 1. Tap the courtside tablet, or scan the court's QR code | 1. Scan the court's QR sign | 1. Sign in with Google |
| 2. Enter an email | 2. Pick the game time, enter an email | 2. Book the court and pay online (or a free / staff booking) |
| 3. Hit record and play ("no apps, no downloads") | 3. Start game: it records at once, free, up to 15 saves | 3. On the booking's page: "I'm at the court — start recording" |
| 4. The replay link arrives by email | 4. Live view and saves, then the whole game's Google Drive link by email | 4. Live view and saves, then the whole game as a Drive link |
| Only players inside the facility can start | Whoever scans the court's sign | The booking is the gate |

## What they have that we don't

| # | What they have | Where DGSports stands |
| --- | --- | --- |
| 1 | **An on-site check.** Recording can only be started from inside the facility | Neither edition checks where the player is. The platform's booking stands in for it. On standalone, anyone who has the court QR's link can start a game. If its start page can only be reached on the venue's Wi-Fi, that works as an on-site check already. This hasn't been checked |
| 2 | **More venues they can name.** Four live, one coming soon | One live venue: Big Pickle. This is a sales gap, not a product gap |

**Now level** (not gaps):

- **Start in seconds with no account or booking.** Standalone does this: QR, email, play.
- **The replay emailed to the player.** On standalone, the Drive link goes to the email that started the game. On the platform, it goes to the booking's email.
- **A packaged offer.** We offer the same package: installation, subscription and support.

**On their roadmap, not built yet** ("Release timing to be announced"):

- **Companion app.** We already have one, on the web and on the phone (platform).
- **Tournament instant replay.** We have tournaments, but no replay for tournament matches.
- **"AI Replay Assistant".** It "finds your best rallies and builds highlight reels". Ours is [CR-062](change-requests/CR-062-highlight-reels/request.md) (Requested). Neither of us has it today.

## What we have that they don't

None of this is mentioned anywhere on their site. **Video** is in both editions. The rest is the platform only.

| Area | DGSports |
| --- | --- |
| **Video** (both editions) | Live view during the game, with rewind. Live streaming to Facebook or YouTube. Two cameras per court. "Save the last N minutes", with a preview. The whole game goes to the court's own Google Drive, and no video is kept in our cloud |
| **Booking and payments** | Online court booking: many hours and courts in one order, cancel or move, refunds. Online payment by Xendit or TLPE (PLAN-012), into each company's own account. Pay links from the desk |
| **Player app** | On the web and the phone: Google sign-in, profile and photo, follows. A Play tab with games and Drive links. Notifications. It installs on a phone and shows link previews when shared |
| **Community** | Open Play with signups, fees and a fair rotation queue. Tournaments with brackets, live scoring and paid entries. Clubs and coaching clinics |
| **Venue operations** | The Admin portal: venues, courts, cameras, games, the booking day grid, payments and dashboards. Roles and permissions, an audit trail, and alerts when a box goes offline. A courtside device paired to the game (live view, timer, Stop). A TV court board |
| **Platform** | Multi-company SaaS: each venue company has its own staff, settings and payment account, run from our back office |

## Feature by feature

✓ = has it · ◐ = partly · ✗ = not mentioned · ⏳ = planned

| Feature | Dink On Cam | DGSports standalone | DGSports platform |
| --- | :-: | :-: | :-: |
| Record a whole game | ✓ | ✓ | ✓ |
| Start with no account or booking | ✓ | ✓ (court QR + email) | ✗ |
| On-site check | ✓ | ✗ (unchecked, see above) | ✗ |
| Replay emailed to the player | ✓ | ✓ | ◐ (to the booking's email) |
| Save a highlight with one tap | ✓ | ✓ (with preview) | ✓ (with preview) |
| Live view while recording | ✗ | ✓ | ✓ |
| Live streaming (Facebook / YouTube) | ✗ | ✓ | ✓ |
| Two cameras per court | ✗ | ✓ | ✓ |
| Video kept off our cloud (venue's Drive) | ✗ | ✓ | ✓ |
| AI highlight reels | ⏳ | ⏳ (CR-062) | ⏳ (CR-062) |
| Player app | ⏳ | ✗ | ✓ |
| Court booking and online payment | ✗ | ✗ | ✓ |
| Open Play, tournaments, clubs | ⏳ (tournament replay) | ✗ | ✓ |
| Staff admin | ✗ | ✓ (sessions, venue) | ✓ (full) |
| Multi-company platform | ✗ | ✗ | ✓ |
| Package: install, subscription, support | ✓ | ✓ | ✓ |
| Venues live | 4 (+1 soon) | 1: Big Pickle | 1: Big Pickle |

## What this means

1. **On their own ground, we're level.** Standalone matches their walk-up flow, and the package is the same. Live view, streaming and two cameras put us ahead even there.
2. **For a venue that wants one system to run its business, they have no answer.** The platform adds booking, payments, Open Play, tournaments and clubs.
3. **What's left is mostly sales.** They can name four venues; we can name one. Their on-site check is the only product gap, and it may already be covered (see "What they have that we don't").

## Recommended next steps

| # | Step | How |
| --- | --- | --- |
| 1 | **Match the edition to the venue.** Walk-in venues get standalone; venues that take bookings get the platform | Sales pitch and deck |
| 2 | **More venues to name.** Use Big Pickle as the reference venue: a case study, clips, a quote from them | Sales |
| 3 | **Highlight reels before they ship their AI assistant** | CR-062 (waiting on the owner's answers) |
| 4 | **Check the on-site question on standalone.** Can its Start a game page be reached from outside the venue's Wi-Fi? If so, limit it | Check first; a change request on `standalone` if needed |
| 5 | **Say what we already do in our marketing.** Live view, streaming, two cameras, booking, Open Play and tournaments are all things they lack | Landing page and sales deck |
| 6 | **Email the replay to every player in the game** (optional) | Small change request |

## Limits of this review

- **Their FAQ answers aren't readable.** The page loads them in the browser, and our reader got only the questions. These are unknown:
  - how long recordings are kept, and where;
  - what equipment is included;
  - whether existing CCTV can be reused;
  - what happens when the internet or a camera fails;
  - branding options;
  - installation time and prices.

  The FAQ and the search description mention "cloud storage" and "video delivery", so they probably keep videos in the cloud.
- **Claims are marketing copy** and unchecked. Absence from the site doesn't prove they don't have something.
- **Sources.**
  - **Their side:** only dinkoncam.com was read (Home, About, Tournaments, Roadmap, FAQs, Contact). Social pages and venue reviews weren't.
  - **Our side:** the platform's facts come from `main`; the standalone edition's from the `standalone` branch (CR-053).
  - **The package and Big Pickle:** from the owner, 2026-12-03.
