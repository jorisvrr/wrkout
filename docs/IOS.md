# iPhone app and widgets

`ios/WRKOUT.xcodeproj` holds a small SwiftUI companion and four widgets. The companion keeps the connection for the widgets; the full app is the web app.

## Install

Needs Xcode 27 and iOS 26 or later.

1. Open `ios/WRKOUT.xcodeproj`. For another Apple account, change the three lines in `ios/Config/Project.xcconfig`.
2. Connect the iPhone, choose it at the top and press Run. The first time, allow the developer under Settings › General › VPN & Device Management.
3. Open WRKOUT and enter the server's address (your production address, or at home `name-of-your-mac.local:3200`) and your password. The password is not stored; the iPhone gets its own token, visible under Settings › Access and Face ID.
4. Hold the Home Screen › Edit › Add Widget › WRKOUT.

With a free Apple account the app stops after 7 days until you press Run again. Unsent water and completed workouts are kept. Other options: [HOSTING.md](HOSTING.md#iphone-app-the-7-days).

`WRKOUT_SERVER` in `ios/Config/Project.xcconfig` fills in the address for you.

**Face ID.** In the app, choose whether it opens at once, always asks, or asks after a while. It protects what the app shows. Widgets keep working, so what they show is visible on your Home Screen.

Trying it with fixtures: run `npm run dev:fixtures -- --lan`, connect to `name-of-your-mac.local:3201` and use the password `fixtures-only`. To switch to your own data later, connect the app to the other address.

## Widgets

| Widget | Sizes | Shows | Does |
| --- | --- | --- | --- |
| **Water** | Small, medium | Today's total | Adds a glass: two amounts on small, up to four on medium |
| **Steps** | Small, medium | Today's count and hourly chart | Updates by itself, starts again at midnight. A refresh button asks Google at once |
| **Condition** | Medium, large | Strain, recovery and sleep as WRKOUT estimates. Large adds what Fitbit measured | Updates by itself, or with its refresh button |
| **Calendar** | Medium, large | The current month, completed workouts and weekly streak | Marks today's planned workouts as completed |

- Buttons run in the widget, so WRKOUT stays closed.
- Buttons work offline. The widget then says what is still waiting, and sends it once at the next connection.
- Changes from the web app appear at the next refresh. The widgets ask for one about every 30 minutes; iOS decides the exact moment. The app also asks in the background.
- How it avoids lost and double entries: [ARCHITECTURE.md](../ARCHITECTURE.md#widget-data-how-a-glass-of-water-stays-right).

## Check on the iPhone

All widgets and sizes are tested in the simulator on iOS 26.5 and 27.3, with WRKOUT closed. Going offline and reconnecting is tested on 26.5. On a real iPhone, installing, signing in and fetching data work. Still to check there:

- [ ] Water: a tap changes the number at once and the digits roll. On the 27.3 simulator the number is right but jumps, with every official way to animate it; on 26.5 the same code rolls.
- [ ] Calendar: tap today's planned workout. It goes from 25% to full colour, the total goes up by one, and the web app shows it too.
- [ ] First tap after a while on a medium or large widget: the 26.5 simulator showed one dark frame (1/60 s).
- [ ] Refresh button on Steps and Condition: new numbers appear, WRKOUT stays closed.
- [ ] Face ID in the app: closing and opening asks for it, and the widgets still work.
- [ ] Airplane Mode: tap water three times and complete a plan, turn it off, open WRKOUT. Everything arrives once, with the right time.
- [ ] Tinted and clear Home Screen, and after a night on standby: new day, empty water and steps.
- [ ] Web app from the Home Screen: status bar, keyboard while logging sets, swipe back, sheets, smoothness of the glass.

## Design notes

- Buttons use `.plain` with a drawn capsule. With `.bordered`, iOS 27.3 (simulator) showed the previous total until the next touch, which could make you log a glass twice.
- The companion uses Apple's own glass button style. Widgets leave the glass to the system, which applies it when the Home Screen is clear or tinted.
