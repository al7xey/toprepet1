# Account entry: field spacing and short-window flow

Baseline: main `17d617a`. The measurements below are from local Chromium through the public header and the actual account forms, not a component mock. Changes apply only to account entry and the initial student survey; shared styles and homepage are unchanged.

| ID | Verified issue and treatment |
|---|---|
| A01 | At 900×400 the login submit required scrolling below excess gaps. Reduced the vertical distance to it while respecting the user's final instruction to keep email and password in one column. |
| A02 | Login field-label and input spacing varied around the recovery link. The slot now has a consistent padding and the recovery link keeps its independent target. |
| A03 | At 1440×940 signup spilled to y=1002 and the existing-account link was clipped. The revised spacing preserves the original one-column order at every width, including desktop. |
| A04 | On 390×844 the submit button of the tall signup form ended at y=830 and the entry link began below the viewport. The denser vertical grid brings submit fully into view earlier, without deleting labels or fields. |
| A05 | At narrow widths the legal links and separator flowed as one paragraph with parts on adjacent lines and 19px link targets. Each link now has separate room, a 44px link area and no dangling separator. |
| A06 | The consent checkbox was a short single-line action even though its wording could wrap. Its row is a stable 44px target with a distinct consent group; room for validation is inside that group. |
| A07 | Password fields combined old negative margins with different sizes for the visibility control. The button occupies a stable 44×44px area inside the field gutter, with a non-overlapping input text region. |
| A08 | The representative wrong-credentials error appeared after the submit action but did not take focus. Focus and scroll now reach the error via the same auth feedback handling already used by signup. |
| A09 | Login, signup and reset could retain stale server feedback as soon as the user corrected credentials. Changing the relevant form content clears the corresponding feedback, without hiding other validation. |
| A10 | During network signup, tabs and form fields could change while a different payload was in flight. Role, consent and credentials now visually freeze for the submitted attempt, then return to editable state. |
| A11 | Reset success on 390×844 wrapped a long email inside the explanation and left a 484px-tall message. The email gets its own full-width wrapped line and the success card is shorter, while not revealing whether the address exists. |
| A12 | The two reset actions used a two-column button grid. They are now natural-width actions in one flex row, with wrapping only when the text does not fit. |
| A13 | Invalid reset tokens and verification responses used a bare alert below the form with no focus handoff. These now use the same accessible error position and focus recovery as the other forms. |
| A14 | Onboarding progress was rendered as an extra page section above the title, pushing the three step headings down 74–75px relative to other auth routes. Progress is now inside the card and the same page-title axis is preserved. |
| A15 | On subject selection the user had to scroll through the entire catalog merely to skip this optional step. An explicit skip action sits above the long list until a subject is chosen; the original Back/Continue actions and selected state remain. |
| A16 | Onboarding action buttons inherited inconsistent wizard width and stretch rules. The two actions now share one two-column row with clear gaps and wrap inside their bounds. |

The browser proofs inspect geometric separation and hit testing, not only CSS strings: visible action center, paired field geometry, ≥44px targets, no horizontal overflow, error visibility, and focus. Local HTTP spacing scenarios use a fresh SQLite DB and the Django in-memory email capture backend; no real addresses, email delivery, or deployed environment are used. Synthetic screenshots cover 12 screen states in five viewport sizes, including 320×350 and 900×400.
