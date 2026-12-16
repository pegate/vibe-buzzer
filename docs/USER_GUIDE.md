# User guide

1. Run `npm ci` and `npm start`. The default address is `http://localhost:3000`.
2. Open `/board` on the projector, `/host` for the organizer, and `/` on a participant phone. Participants can scan the board's QR code and enter a team name. The host enters the PIN.
3. Choose a mode. In **written answer**, players type and submit one final answer for the host to review. In **buzzer**, players press and answer aloud. These two modes do not add automatic points. In **multiple choice**, the host selects the correct A–D option before opening; players select and submit, and correct answers receive points at reveal.
4. Open the question on the host screen. Submissions are accepted only for that round. In written answer and multiple choice, use **Lock & Reveal** to close submissions and show results. The board hides answers before reveal. In buzzer mode, lock the round when ready.
5. Use host page controls to move through results. Use **Next Question** to clear the current round. Use **Show Leaderboard** after a closed round to project overall points, then return to results if needed.
6. Use the host's CSV or JSON controls to export results. `/export` requires a valid host session token.
7. To begin another event, close the open round and use **New Event** on the host screen. Enter the displayed confirmation text. This clears teams, scores, and history; participants join again with new team names.

The public URLs remain `/`, `/host`, and `/board`. `/health` and `/qr` provide health checks and participation.
