# FlexiTime

FlexiTime is a browser-based DTL prototype for RVCE CSE-F. It combines a weekly timetable, clustered deadlines, student-protected time, and faculty/coordinator controls in one shared demo workspace.

## Run locally

The app uses native JavaScript modules. Browsers block local module imports from `file://`, so serve the folder over HTTP. With Node installed, use the included dependency-free server:

```bash
node dev-server.mjs
```

Open `http://localhost:8000` in a current browser. Alternatively, `python -m http.server 8000` or `npx serve .` also works.

## Implementation status

- The project uses the existing dependency-free Vanilla JavaScript architecture and localStorage.
- Student, Faculty, and Coordinator roles share one persisted browser state.
- Weekly views, deadline and swap workflows, personal tasks, attendance, bookings, announcements, notifications, rules, reports, and CSV export are implemented.
- Run business-logic tests with `node --test tests/*.test.mjs`.

## Deploy free

- **GitHub Pages:** Push this folder to a GitHub repository, then choose **Settings → Pages → Deploy from a branch** and select the branch and root folder.
- **Netlify:** Choose **Add new site → Deploy manually** and drop this folder, or connect the GitHub repository. No build command is required; the publish directory is `.`.
- **Vercel:** Import the repository, choose **Other** as the framework preset, leave the build command empty, and set the output directory to `.`.

## Three-minute demo

1. On the login screen, choose **Student**. Point out Thursday’s 100/100 load, the deadline pile-up, and DBMS attendance at the 75% floor.
2. Use the floating **Demo mode → Student requests a swap**. Switch **Viewing as** to Faculty; approve the new Arjun request. Switch back to Student → **Weekly planner** and show the moved class and notification.
3. Switch to Faculty → **Deadline scheduler**. Submit a major deadline for Thursday. The hard rule blocks it and suggests three lower-load dates; choose one.
4. Return to Student → **Weekly planner → Auto-balance my week**. Review the before/after scores and apply the suggested personal-task move.
5. Open Student → **Free periods**. Book Tuesday’s full session to join its waitlist, then book another open period. Cancel a booking to see seats return.
6. Switch to Coordinator → **Rules engine**. Raise the daily major-deadline limit from one to two and show that Friday can now accept another major item. Finish at **Reports → Export CSV** or **Print / Save as PDF**.

## Rules in plain English

- **Daily load score:** class slots add five points each; lab slots add extra weight; long consecutive runs and due work add points; protected time reduces some load. The score is clamped to 0–100 and labelled Balanced, Busy, or Overloaded.
- **Deadline clash check:** count the batch’s major deadlines on the selected day. If the count reaches the coordinator’s limit, block the save and rank up to three eligible weekdays by current load.
- **Swap eligibility:** reject same-slot requests, timetable/lab overlaps, a closed swap window, a full section, a monthly quota overrun, or course attendance below the configured minimum. The eligible request is shared with Faculty; approval moves the class and emits a notification.
- **Attendance calculator:** calculate current attendance, then solve `present / (held + missed) ≥ minimum` for safe absences. If below the minimum, calculate the consecutive attended classes needed to recover.
- **Free-period booking:** reserve the next seat when space exists; otherwise place the student in a first-in-first-out waitlist. A cancellation promotes the next person.
- **Week balancer:** try moving personal tasks across eligible weekdays and keep a move only when it lowers the standard deviation of the six daily load scores. The preview is separate from saved data until Apply.

## Next improvements

1. Replace the local mock store with an authenticated API and role-based permissions.
2. Generate timetables with a multi-constraint solver for room, faculty, lab, and attendance constraints.
3. Integrate the RVCE ERP/LMS for course rosters, attendance, calendars, and assignment dates.
4. Add a mobile app and calendar sync with Google Calendar/Outlook.
5. Validate the load weights and well-being nudges with a CSE-F pilot and faculty review.
