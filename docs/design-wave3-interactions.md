# Third visual audit: request response, chat, identity, booking states

Baseline: published e23b748 tree (cd49e950; local equivalent c71ec20). Findings below are new relative to the second audit. The product homepage and shared shell styles are unchanged. The chat-root back button override was removed but is not counted here because the shared menu-root policy owns it.

| ID | Before → after |
|---|---|
| WI01 | Chat list loading became a one-line caption and then jumped to rows → a short skeleton keeps the avatar/preview structure stable during loading. |
| WI02 | Failure to load chats displayed a loose error with no immediate action → grouped failure with a direct retry in the list. |
| WI03 | Chat search with no results was bare text and a detached button → one glass group with a recognizable search state, guidance and the existing reset. |
| WI04 | The blank right column showed an isolated icon/sentence → compact and legible idle surface; clear explanation that a thread will appear there. |
| WI05 | Unavailable conversations offered retry even on a permanent 403/404 → permanent failure includes a link back to the list; temporary errors retain retry. |
| WI06 | Message loading used a single line above the empty composer → skeleton bubbles show what is loading without suggesting the history is actually empty. |
| WI07 | A blocked thread replaced the composer with a hard, full-width white stripe → rounded glass state with lock and a readable long-text layout. |
| WI08 | Chat report count was buried inside the guidance, with only a disabled button after exceeding the limit → separate counter and a linked correction beside the editor. |
| WI09 | The consequential “also block” choice looked like another line of text → grouped, ≥44px option that also looks disabled while the report is in flight. |
| WI10 | Report confirmation embedded the case identifier in a paragraph, with focus left behind on the removed submit action → isolated reusable case number and a focused receipt region. |
| WI11 | Booking loading and failure screens lost the title and context entirely → route title remains present before choices load and on unavailable-introduction states. |
| WI12 | A missing tutor led to generic “retry” instead of a viable next step → dedicated booking state and a return to the tutors catalog. |
| WI13 | Pending booking rendered generic, equally sized strips → skeleton geometry mirrors calendar/total when the workspace has room. |
| WI14 | Independent booking subject and duration fields looked as if they were floating around unrelated sections → grouped settings surface only when a choice actually exists. |
| WI15 | Consent was unbounded and its error easy to miss alongside the notes → clear tappable group and distinct invalid edge without layering a separate white card. |
| WI16 | A stale chosen time could be shown as an orphan grey sentence → matching contextual warning within the calendar after the real availability check. |
| WI17 | A no-availability message nested a second full surface in the calendar card → one surface around the existing message and contact action. |
| WI18 | Expired/invalid email link still said “Подтверждаем почту” above the generic failure card → honest failure title with a single recovery surface; only transient errors offer recheck. |
| WI19 | Resend cooldown changed the label and width/shape of the action → same button label, tabular count shown below in its own secondary zone. |
| WI20 | Tutor reply dialog used the generic warm info block for request context → neutral glass topic/level and budget, paired with price on wide screens. |
| WI21 | Amount paid by student and amount received by tutor were compressed into one sentence → separate labeled amounts that can be compared without confusing them with the student's budget. |
| WI22 | Reply character count disappeared whenever field validation replaced the helper → separate legible count stays on screen in valid and invalid states. |
| WI23 | Error from reply validation left focus on the footer well away from its field → focus and scroll return to the first invalid input. |
| WI24 | Price, message, and slots could still look editable during an in-flight reply → the form clearly locks all visible fields until the submitted snapshot resolves. |
| WI25 | Tutor's selected reply calendar retained the old outlined day/time controls, despite the student booking fixes → graphite selection with separate keyboard ring, forced-color fallback, standardized time pill. |
| WI26 | Removing a proposed time used a short white chip with an undersized hit area → glass chip with ≥44px target and visible clear icon, in a named list. |
| WI27 | There was no visible relationship between heading and the changing how-many-selected suffix → a grouped calendar heading and separate, tabular availability count; the no-window state uses the same notice system. |

## Validation

- Local Chromium screenshot pairs on 320/390/1440: invalid email link, chat search without results, chat report, missing-booking state, booking choices, tutor reply and chosen-slot state. Development fixtures only.
- Dedicated browser checks cover keeping booking heading on a missing record, a single email-failure surface, validation focus and selected slots in tutor reply, and report length error alongside its counter. Broader regression suites cover chat/booking protection, and email verification uses synthetic intercepted HTTP rather than real email.
