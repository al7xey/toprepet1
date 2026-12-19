# Additional frontend audit: authentication, profile, conversations and booking

Baseline: `de3e640`. Only route components and their scoped styles changed; the public home and shared theme were not altered in this patch. Counted by distinct user-visible problem, not declarations, changed files, or number of affected routes.

| ID | Before → after |
|---|---|
| I01 | Variable centered authentication headings → stable alignment with their form. This covers sign-in, registration, recovery, verification and onboarding as **one** issue. |
| I02 | A 234px demo panel before the actual sign-in form on wide screens → primary sign-in first; optional identities in one 44px keyboard-operable disclosure. |
| I03 | Demo role tiles jumped on hover inside a separate hard surface → stationary material and toned rim inside the single login card. |
| I04 | Secondary navigation after authentication forms had a roughly 21px link target → wrapping link with 44px hit surface. |
| I05 | The recovery action beside the password label had a 23px hit surface → independently operable 44px control. |
| I06 | Desktop booking confined calendar and summary to a single 520px strip → a 1042px workspace showing the summary next to the choices, with one column on narrow views. |
| I07 | White, separately padded box around summary details inside a glass card → details share their parent’s surface and inner axis. |
| I08 | Price read like another undifferentiated detail → distinct total separated from details. |
| I09 | Cancellation policy looked like a dividing line → recognizable disclosure with a bounded background and room for the open explanation. |
| I10 | Selected booking day was very close to the unselected day → distinct graphite selection plus a separate keyboard ring; forced-colors selection has its own border. |
| I11 | Times on narrow screens resembled another row of date tiles → pill-shaped, tabular hour choices with active treatment. |
| I12 | The same chat profile appeared twice in the header tab order → one named avatar-and-name link. |
| I13 | Avatar at the far end of the chat header made the peer’s name appear off-center → grouped identity centered between equal outside columns. |
| I14 | An enabled send action looked like the attachment/disabled action → graphite primary action with a white arrow only when sending is available. |
| I15 | The current conversation could be mistaken for a hovered row → persistent selected surface and depth. |
| I16 | Mobile date separator lost the surface shown on desktop → common legible date pill. |
| I17 | Inline reply editor added an opaque white layer → same translucent material as the conversation shell. |
| I18 | Forward recipient choices retained hard legacy edges and weak selection → separate rest/selected surfaces with a stable minimum hit area. |
| I19 | An unbroken recipient name in forwarding could force the name cell wider → shrinking column contents and wrapping. |
| I20 | Manual copy fallback exposed an unpadded textarea outside a field → padded, bounded text area that fits the sheet. |
| I21 | Mobile conversation header used an opaque surface unrelated to the private workspace → consistent glass material, solid fallback with reduced transparency/high contrast. |
| I22 | Profile role spanned the entire available width (846px in desktop fixture) → content-sized badge (64px). |
| I23 | Identity card lost grouping on mobile → compact, rounded identity surface around avatar and metadata. |
| I24 | Profile metric icons used a separate tile shape → circular tokens; metric values have stable digit widths and rows align at the top. |

## Verification

- Local Chromium from the production code with demo fixtures: actual screenshots at 1440×940 and 390×844, before/after for seven views (login, signup, reset, conversations, active chat composer, account, booking).
- 12 Playwright checks passed: 3 new scenarios plus the existing chat-to-profile navigation scenario, each at widths 1440, 390 and 320. They cover keyboard disclosure, the title axis, touch targets, draft state, unique profile target, layout switch and date/time review. Other modal styles were checked in source; the screenshot set is not evidence that every fallback dialog was opened.
