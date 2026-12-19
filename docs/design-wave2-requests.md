# Additional frontend audit: requesting and receiving offers

Baseline: `f8dc628` (request routes unchanged since `de3e640`). Scope: public/embedded request form and the student's response workspace. No home or shared CSS changes. Each entry describes one user-facing mismatch, not a count of styles or routes.

| ID | Before → after |
|---|---|
| R01 | The two-step form never showed where the user was in the process → compact progress surface with a graphite current-step token. |
| R02 | Public form title moved horizontally by 17px between desktop steps and sat away from the cards → both titles start on the form axis. The sitewide heading rule covers the same principle; do not count it twice in a combined total. |
| R03 | Guest-form back went to a protected section, showing sign-in on exit → the guest exits to the actual starting page; signed-in users return to their requests. |
| R04 | Advancing left keyboard focus down at the button while the page scrolled up → heading/progress focus moves together with the visible step, including inside the embedded form. |
| R05 | Entire 1184px-width panels stacked for little sets of options, including stretched paired range inputs → use 928px workspace with parallel short groups on desktop; keep one column in compact or embedded contexts. |
| R06 | “Все” was a bare, hard-to-interpret text action → a bounded glass disclosure with a 44px target and an icon reflecting expanded/collapsed state. |
| R07 | Selected options relied on an inset outline instead of a filled glass state → graphite selected chip, distinct keyboard outline, and high-contrast border fallback. |
| R08 | At 320px the original subject cards needed a 575px strip before the next group → tighter consistent chip padding and gaps preserve 44px controls and reduce scroll. |
| R09 | The optional budget was presented like a required input and its scale hint vanished when a maximum was entered → marked optional; explanation stays in one place. |
| R10 | Description limit was buried in the help sentence and removed by validation → distinct, tabular count remains beside the field after correction or error. |
| R11 | Missing groups showed bare error lines without a distinct visual grouping → bounded color-tinted error tags next to their controls. |
| R12 | Desktop original request began at y=807 below the two replies and was removed from comparison → original request starts beside the reply list at y=147. |
| R13 | Non-interactive detail cards still acquired a warm hover outline as if clickable → fixed glass depth, while buttons remain actionable. |
| R14 | A quoted price displayed as “от” without a unit → quoted amount is explicitly “за урок”, and the amount stays grouped with its label in a stable header. |
| R15 | Offered times were adjacent bare text before acceptance → each time is a labeled passive token; only after acceptance does it become a booking link. |
| R16 | Buttons consumed two full-width rows even at 390px → accept and profile share one row if room permits and stack intentionally where it does not. |
| R17 | Opening a chat with a failed offer left error below the actions, out of context/keyboard focus → the alert appears directly above actions, receives focus for the active attempt and Tab returns to retry. |
| R18 | Closed request status was only below all replies → immediate state notice explains that new offers are off and old ones remain. |
| R19 | Missing/private request showed a generic error with no visible recovery action → dedicated state with an explicit return to requests or notifications. |
| R20 | Closing a request could report an error without moving into the visible reading order of the sheet → the confirmation sheet gives its visible error focus and scrolls it into view without changing the existing write/recovery behavior. |

## Validation

- Local Chromium screenshots before/after, with demo fixtures at 1440, 390, and 320 px: both steps, validation, offer details, accepted offer, close sheet, accept error, and missing request. These are local app screenshots.
- Playwright coverage exercises the two-step focus order and geometry, price label, pre/post-accept time, no new lesson on chatting, error focus and the missing request return route. Existing request validator, catalog/request workflow and close behavior checks were retained.
