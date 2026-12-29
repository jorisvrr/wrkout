# Interface audit before the iOS redesign

Every screen was compared with Apple's Human Interface Guidelines (materials, tab bars, sheets, motion, segmented controls, toolbars, layout) and the Apple Design skill. The screenshots are in `before/`.

| Where | What made it feel like a website | What replaces it |
|---|---|---|
| Tab bar | Opaque, full width, hairline on top. The add action sat between the destinations. | Floating glass capsule with four destinations. Add is a separate control beside it. |
| Navigation | Each screen was a page load. Tabs lost their place. No swipe back. | Tabs stay mounted, each with its own stack. Push, pop and swipe back share one spring. |
| Titles | Fixed size, scrolled away. | Large titles that collapse into the toolbar. |
| Surfaces | One flat background cut up by hairlines. | Three solid layers and grouped cards. Hairlines only between rows of one list. |
| Type | Uppercase labels everywhere, a 76 px number. | iOS text styles in sentence case, scaled by the phone's own text size. |
| Today | Two ways to log a workout. Metrics spread over five sections. "Sleep" shown twice. | One add button. One steps card, compact modules, one card for strain, recovery and sleep. |
| Charts | Square bars, no value axis. | Rounded bars, two gridlines with values, scrubbing, week and month history. |
| Calendar | Underlined website tabs. A period change replaced the grid at once. | Segmented control with a sliding thumb. Periods follow the finger. |
| Training | Tall text blocks with full-width buttons. | Compact modules: one tap starts logging, the rest is in a menu. |
| Logging | Form fields in a page, a delete cross on every set, Save twice. | Full-screen modal, Cancel and Save in the toolbar, one card per exercise, swipe or menu to remove a set. |
| Sheets | One height, CSS keyframes, could not be caught halfway. | Springs, medium and large detents, dimming tied to the sheet, a question before unsaved changes are lost. |
| Settings | A plain list. The Google Health screen told you to read a file. | Inset groups with icons and values. Plain connection states, with set-up instructions on their own screen. |
| Empty states | One grey sentence. | Icon, title, explanation and the next step. |

Apple keeps Liquid Glass for controls and navigation. WRKOUT does the same: numbers, charts, records and lists are on solid surfaces.
