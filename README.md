# PokePings Queue (Firefox)

Hold lots of store waiting-room queues (Costco and other Queue-it waiting rooms) in Firefox.

- Every queue opens in its **own Firefox container**, so it has its own cookies and joins as a brand-new visitor.
- Queues open **a few at a time** in a queue window. Solve each captcha; once a tab is in line it is **hidden**
  (it keeps running and keeps its place) and the next one opens.
- The **sidebar** lists every queue with its wait, Costco's progress bar (with the hot dog) and how long it has been held,
  closest to the front first. Click a queue to bring its tab back.
- A soft sound when a queue is almost through (90% or 5 minutes), and a chime plus a notification when it lets you in.
- Closed a queue's tab by mistake? Its container still has the waiting room's cookie: click it to open it again in line.

The extension only reads the queue tabs it opened. It never clicks or solves anything: you solve every captcha yourself.

## Install

**To try it (until Firefox restarts):** open `about:debugging#/runtime/this-firefox`, press **Load Temporary Add-on…**
and pick `manifest.json` in this folder.

**To keep it / share it:** Firefox only installs signed add-ons. Sign it free at
<https://addons.mozilla.org/developers/addon/submit/distribution>: choose **On your own**, upload
`PokePings-Queue-<version>.xpi`, and download the signed `.xpi` it gives back. Anyone can install that file by dragging it
into Firefox.

## Use

1. Click the PokePings Queue button in the toolbar to open the sidebar.
2. Paste the store link, pick how many queues and how many at a time (4 is best), press **Start**.
3. Solve the captcha in each tab that opens. The first time a tab is hidden, Firefox shows a note that an extension is
   hiding tabs: keep it.
4. Leave the queue window open. Closing it closes the hidden tabs too (you can open each one again from the sidebar).
