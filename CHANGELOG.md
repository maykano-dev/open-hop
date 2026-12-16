# Changelog

## v2.2.1

### Fixed
- **Wayland mouse sharing when GNOME Shell helper is inactive (and on KDE/Sway/Hyprland):** Added compositor-independent passive `/dev/input/event*` mouse & touchpad edge tracking while ungrabbed, so moving your pointer off a screen edge from a Wayland PC works immediately even when `dev.openhop.Shell` is inactive or on non-GNOME Wayland desktops (instead of stalling on XWayland `query_pointer`).

## v2.2.0

### New
- **Native Linux Wayland server capture:** Linux Wayland computers can now share their own mouse, touchpad (including 2-finger scrolling), and keyboard with other computers via `evdev` + `EVIOCGRAB` and GNOME Shell pointer tracking (with automatic `udev` input rules and built-in `Ctrl+Alt+Shift+R` failsafe).
- **Password-manager-aware clipboard privacy (Windows, macOS & Linux):** Automatically detects concealed/transient clipboard formats (`ExcludeClipboardContentFromMonitorProcessing`, `Clipboard Viewer Ignore`, `org.nspasteboard.ConcealedType`, `x-kde-passwordManagerHint`, `application/x-keepassxc-secret`, etc.) so copied passwords from 1Password, Bitwarden, KeePassXC, and Apple Passwords are never synced across computers or stored in clipboard history.
- **Native DDC/CI monitor input switching:** Optionally switch a shared monitor's input source (MCCS VCP `0x60` — HDMI, DisplayPort, USB-C, DVI, VGA) automatically when your pointer hops onto a computer (Windows `dxva2.dll`, Linux `ddcutil`, macOS `m1ddc`/`ddcctl`), with a **Test** button in Settings.
- **Pointer & Edge Tuning (applies live):**
  - Global pointer speed (`0.25×`–`3.00×`) plus per-computer speed overrides with sub-pixel fractional accumulation.
  - **Reverse Scroll (Mac ↔ PC)** to match natural scrolling across macOS and Windows/Linux.
  - **Edge Delay** (0–400 ms) and **Edge Resistance** (0–120 px) to prevent accidental hops when reaching for scrollbars or close buttons.
  - Toggleable **Fullscreen Game Guard**.
- **Desk Profiles:** Save, switch, and delete named screen arrangements right under Arrangement (e.g. "Home Desk", "Docked", "Travel").
- **Live Diagnostics HUD:** Real-time input capture health, active/pinned screen indicator, blocked-hop reason (e.g. fullscreen guard, pointer pinned, edge delay), and live per-computer RTT latency (`ms`) + Cable/Wi-Fi link badge in Diagnostics and Your Computers cards.

### Improved
- **Island polish:** Added a **Clear** button in the Clipboard tab (clears unpinned history while keeping pinned items) and a subtle **Pinned** indicator in the resting Island pill when pointer pinning is active.
- **Resilient installer & in-app updater:** Both `scripts/install.sh` and the in-app updater now avoid failing when `/tmp` is a tight or full `tmpfs` by falling back to `~/.cache`, and the in-app updater uses a 5-minute download timeout.

## v2.1.4

### Fixed
- **Mouse and keyboard sharing stopping until you quit and reopen OpenHop** across Windows, macOS and Linux:
  - **Self-healing input capture:** Replaced the process-lifetime capture lock with a supervised capture manager that automatically recovers if an OS hook/capture thread exits, instead of spinning silently on a closed channel.
  - **Windows:** Removed synchronous `ShowWindow` calls from inside `WH_MOUSE_LL` and cross-thread window calls during suspend/resume, routed commands through `PostMessageW`, added `WM_POWERBROADCAST` / `WM_DISPLAYCHANGE` hook refresh, and re-parks drifted cursors after UAC or lock screens.
  - **macOS:** Added a `CGEventTapIsEnabled` watchdog that re-enables or recreates the event tap after sleep/wake, Fast User Switching, or Secure Input, and unified CoreGraphics cursor hide/show tracking so cursor visibility can't drift out of balance.
  - **Linux (X11 & Wayland):** X11 capture now reconnects on transient X errors and refreshes screen geometry on monitor hotplug; `uinput` uses a fixed high-res tablet axis mapped dynamically to the current screen; X11 pointer/monitor queries reuse a cached connection.
  - **Engine & network stability:** Reconnecting peers match by authenticated device ID (surviving Wi-Fi ↔ cable / IPv6 / DHCP IP changes without breaking the layout), failed client `DriveStart` grabs roll back cleanly, lost OS grabs self-heal, bulk window/file routing no longer blocks input reader or engine threads, TCP keepalives and IPv6 multicast refresh handle sleep/wake, and high-polling-rate mice coalesce deltas smoothly.
  - **Desktop watchdog & instant recovery:** The background watchdog now restarts an unexpectedly exited engine, Pin shortcut is unified to `Ctrl+Alt+Shift+Space`, and **Reset Mouse & Keyboard** (`Ctrl+Alt+Shift+R`, tray menu, and Settings › Options) resets hooks/grabs without restarting.

## v2.1.3

### Fixed
- **AirDrop could take a Linux computer off Wi‑Fi for good.** Many Wi‑Fi cards (Intel ones, for example) can only be visible to iPhones by leaving the Wi‑Fi network, and "always visible" kept them that way. Now AirDrop stays visible all the time only on a USB adapter used just for AirDrop, or on a card known to stay on Wi‑Fi; on any other card it's 10 minutes at a time, after which Wi‑Fi comes back. A computer left in that state gets its Wi‑Fi back as soon as this version starts. The set-up no longer switches AirDrop on by itself.

## v2.1.2

### New
- **AirDrop set-up on Linux in one click.** Settings › Sharing › AirDrop now says whether this computer's Wi‑Fi card can do AirDrop (and if not, that a MediaTek MT7612U USB adapter will), and **Set Up** installs everything in a terminal you watch: omdrop-owl, omdrop, and the card to use. A USB adapter becomes the computer's AirDrop card on its own, so its Wi‑Fi stays as it is.
- When AirDrop is set up but not visible, Settings says why.

## v2.1.1

### New
- **AirDrop is always on.** Once it's set up, this computer stays visible to iPhones and Macs nearby, all the time, and comes back by itself after a restart (switch it off under Settings › Sharing › **Always Visible to iPhones and Macs**). On a Linux computer whose Wi‑Fi card can't stay on Wi‑Fi while visible, it's 10 minutes at a time instead, so you never lose your internet.
- **AirDrop in the island**: drag files onto the island and drop them on **AirDrop**.

## v2.1.0

OpenHop moves from 0.x to 2.1: the same app, with version numbers that say how far it has come.

### New
- **AirDrop on Windows too**, with a MediaTek MT7612U USB Wi‑Fi adapter (about $20, any brand using that chip; Windows keeps its own Wi‑Fi). **Settings › Sharing › AirDrop › Set Up** does the rest in a window you can watch (20–40 minutes, once): it sets up Linux under WSL2, hands the adapter to it with usbipd-win, builds a Linux kernel with the adapter's driver, and installs omdrop and omdrop-owl. Then **Send with OpenHop › AirDrop** and **Let iPhones Send Here** work as on Linux, and received files land in Downloads. Experimental: it depends on community projects that are still young.
- **AirDrop on Linux.** With [omdrop](https://github.com/brentkearney/omdrop-plugin) and a Wi‑Fi card that can talk to iPhones ([omdrop-owl](https://github.com/t4t5/omdrop-owl) lists them), **Send with OpenHop › AirDrop** sends files to an iPhone, iPad or Mac nearby (the island asks which one when there are several), and **Settings › Sharing › AirDrop › Let iPhones Send Here** makes the computer visible to them for 10 minutes.
- **Your phone as the computer's camera** (Linux): start it in the phone app's Remote tab and pick “OpenHop Camera” in any video call app. The first time, the computer asks for your password once to set the camera up.
- **Sound follows you**: switch on **Sound Follows You** on the computer with your headphones or speakers, and the sound of whichever computer you're using from it plays there.
- Code signing switches on in the release builds as soon as signing certificates are added to the project.

### Fixed
- **Computers you're using from another one no longer fall asleep or drop off.** A computer counts as in use while your keyboard and mouse are on it from elsewhere (it used to blank its screen, then sleep and disconnect), and the screen lights up when you move onto it. The computer whose keyboard you're using stays awake too, so the others stay connected.
- **The island stuck open after the pointer left it** on some Linux computers (Wayland in particular): it now goes by the window system's own enter and leave signals, not only the page's.
- **Phone pairing is much less fiddly:**
  - The phone waits for a meeting point before it calls the computer, and calls again if no answer comes, so the first connection no longer fails and waits a long retry.
  - Added to an iPhone's Home Screen, the app starts already paired (the Home Screen app has its own storage, so it used to ask for the code again).
  - It says what's wrong: no internet on the phone, or the computer isn't answering.
  - App updates arrive on the next launch, not the one after.
- Update every computer to v2.1: older versions can't connect to it.

## v0.12.0

### New
- **See and use another computer's whole screen**: the island lists a **Whole screen** tile for each computer, opened in a window you can use.
- **Remote help.** On a computer whose owner switched off "Let Others Use This Computer", its screen and windows can still be shared, but only if its owner says yes each time. They see who's asking and choose **Let them in** or **Not now**. While someone is in, a thin red frame surrounds their screen and the island shows who it is, with **Stop**.
- **Cross from any monitor's edge.** With monitors of different sizes or offset from each other, the pointer now crosses to the next computer from any edge that has nothing beyond it, not only the outside of the whole desktop.
- **Smart about sleep.** A computer stays awake while it's busy for you elsewhere (a live window or screen, files moving, someone helping) and sleeps on its own schedule otherwise; the others never follow it to sleep.
- **Shared folder.** "OpenHop Shared" in your home folder is kept the same on every computer: add, change or delete a file on one and the others follow (the newest change wins). Switch it off under Settings › Sharing.
- **Notifications in one place.** Notifications from your Linux computers show on the computer you're using (Windows and macOS don't let apps read other apps' notifications).
- **A website**: https://maykano-dev.github.io/open-hop/ with downloads for every system.
- **Phone:** add files to the shelf from the phone; big files go straight to the phone's storage as they arrive; your computer warns you when an Android phone's battery is low (iPhones don't let web apps read it).
- **Send to Your Phone** sends whole files of any size.

### Changed
- The phone app now lives at …/open-hop/phone/ (it works whichever branch GitHub Pages serves).
- Files sent to a computer show up on that computer only (no more notice on every computer).
- Long file names are shortened in the middle, so the progress ring always shows.
- In the island, resting the pointer on a tab switches to it.

### Fixed
- **The island didn't close on some Linux computers** when the pointer left it: OpenHop now also watches the pointer itself (X11, or GNOME's helper on Wayland) and closes it.
- The phone button's icon is centred.
- Update every computer to v0.12: older versions can't connect to it.
## v0.11.0

### New
- **OpenHop for your phone, on any network.** Scan the code in the island once with an iPhone or Android phone and you get the OpenHop phone app. Add it to the home screen and it's there whenever you need it (no app store). From then on the phone finds your computer by itself, on the same Wi‑Fi or not, at home, at work, on mobile data.
- **Encrypted end to end.** The phone and the computer connect directly (the same technology as video calls), with a second layer of encryption inside, keyed from the code you scanned. They meet through public relays to set up, and those relays only ever see scrambled data. Schools and companies can run their own relay (`phone_relays` in the settings file).
- **Send from the phone to any computer, all of them, or the shelf.** Photos, videos, files, text and links. The computer the phone is connected to passes them on, and the phone shows them on their way.
- **Files fly into the notch.** Sending, the files fly up into the phone app's notch, which grows into a live progress ring. Receiving, they drop into the list with a Save button (the share sheet on iPhone, so they go to Photos or Files in one tap; straight to Downloads on Android).
- **On the computer, live progress right away.** The island shows files from the phone as they arrive, not only when they're done.
- **Your computers' shelf and clipboard history on the phone**: take anything from the shelf, copy any past clip on the phone, or send what you copied on the phone to the computer.
- **Remote**: a trackpad (tap to click, two fingers to scroll or right-click), typing in any language, arrow keys, presenter buttons, the music that's playing, and Focus, Lock All and Sleep All.
- **Send with OpenHop › Your Phone** in the file manager's right-click menu, once a phone is paired.
- **No internet?** The same app is also served by the computer itself on the local Wi‑Fi.
- **New code** in the island's phone view: phones paired before can't connect anymore.

### Changed
- The island opens and closes faster on hover, and notifications show up as soon as they happen.
## v0.10.0

### New
- **Your phone, from the island.** Tap the phone button in the island (or press P) and scan the QR code with an iPhone or Android phone's camera. A page opens on the phone: send photos, videos, files and text to the computer, and pick up files you drop on **Phone** in the island. No app to install. Files from the phone land in Downloads › OpenHop, with Open and Show in Folder in the island; text goes straight to the clipboard. Both need the same Wi‑Fi, and the page's address carries a long random key so nobody else on the network can use it. (Windows may ask once whether OpenHop can use the network: allow it on private networks.)
- **Choose what this computer shares** (Settings › Sharing), for schools, offices and shared computers: whether other computers can control it, whether its keyboard and mouse go to the others, and whether Focus, Lock All and Sleep All reach it. Everything is on by default. What's switched off disappears from the island, and small labels there say what's off.

### Changed
- Update every computer to v0.10: older versions can't connect to it.
- **A smaller island.** Focus, Lock All and Sleep All are now small round buttons next to the status line, with a phone button beside them.

### Fixed
- **The island snapped shut instead of folding up** (and notifications snapped away) on Linux. Changing which part of the window takes the pointer cut the running animation short; that now happens once the island has finished shrinking.
- **Opening and closing on hover is steadier on Linux**: the island reacts to the pointer itself, so it can't miss the pointer leaving.
- On some window managers the island's lane sat on top of the island and swallowed the pointer, so hovering did nothing. The island now stays above its lane, and the lane keeps being retried for a few minutes after login.
- The island stays open while the pointer rests on it (for reading, or scanning the phone code) instead of closing after 12 seconds.

## v0.9.5

### Fixed
- **The island shrank to a thin line after an update or a restart.** Its lane was set up while the previous copy of OpenHop was still quitting (or before GNOME's helper had started at login), failed, and wasn't tried again. It now waits for older copies to quit and keeps trying until the lane is there.
- **Without a lane the island is still visible**: a small pill instead of a thin line (clicks still go through it until the pointer rests on it).
- On Wayland, the island starts following the pointer as soon as OpenHop's GNOME helper is running, without restarting OpenHop.


## v0.9.4

### Fixed
- **The island jumped when opening, closing and switching tabs.** Its window no longer changes size or moves at all where OpenHop follows the pointer (everything around the island lets clicks through), and where it has to (Wayland without the helper), it moves and resizes in one step.


## v0.9.3

### Fixed
- **No lane on Linux with Wayland** (e.g. Ubuntu's default session) until OpenHop's GNOME helper was running: the lane now comes straight away through XWayland, and the helper takes over after the next login.


## v0.9.2

### Fixed
- **The island sat below its lane** on GNOME (the window manager pushed it under the strip, over browser tabs) and then stopped responding to the pointer, so it wouldn't close. It's now a panel-type window that stays in its lane, and the pointer is tracked against where the island really is.
- **The island looks like a notch**: in its lane it hangs from the top edge with curved shoulders, like a MacBook's notch, and opens downward from there.
- A half-typed search no longer keeps the island open forever.


## v0.9.1

**Update every computer** (protocol 12).

### Added
- **The island has a lane of its own** on Windows and Linux: a thin strip across the top of the screen that maximized windows leave free, so the island is always visible and never covers a browser tab or a title bar. Where the system can't keep the strip free, it rests as a thin line as before.
- **Real app icons** in the Open tab, from every computer.
- **GNOME on Wayland**: OpenHop installs a small GNOME Shell helper (active after logging out and back in once) so it can see that computer's windows and the pointer: the island opens on hover there, the lane works, the Open tab shows what's open, and the computer's windows appear in the Control Center (clicking one switches to it; Wayland can't show it live elsewhere).

### Fixed
- **The island now closes by itself** when the pointer leaves it, after a click (e.g. on play) and after dragging files to it; dropping files lands with an animation and folds into the "sending" pill.
- **Open apps were missing**: minimized apps and apps on other desktops count as open (taskbar on Windows, Dock on macOS, the window list on Linux).
- **A computer that locks itself after a while unused no longer locks the others.** Only a lock done by hand, on the computer being used, locks them all.
- Media: cleaner app names ("Firefox", not "Mozilla firefox_…") and no repeated names.


## v0.9.0

**Update every computer** (protocol 11).

### Added
- **Media controls** in the island: what's playing on any computer (Spotify, a video in the browser, music and video apps), with cover art, a progress bar, play/pause, previous, next and shuffle, controllable from any computer. On a Mac: Spotify and Music.
- **A task manager for every computer** in the island's **Open** tab: open apps (dock or taskbar), apps running in the background with their memory use, and all apps. Switch to, quit (or force quit) and open apps on any computer.
- **Live pills**: files on their way with a progress ring that turns into a tick, a song starting, a copy from the clipboard history, an app opening.
- **When an app doesn't open**, the island says so and why.
- Tray: **Clipboard History** and **Apps on Every Computer**.
- A log file (`openhop.log`, next to the settings) to send with bug reports.

### Fixed
- **The island no longer gets in the way.** On Windows and Linux it rests as a thin line that clicks pass through (browser tabs under it work) and opens only after the pointer rests on it, or when files are dragged to it. Notices go away on their own. Hovering no longer makes it flicker.
- **MacBooks with a notch:** the island wraps around the notch instead of hiding things behind it; on other Macs it sits inside the menu bar.
- **The island in the middle of the screen** on Linux with Wayland: it's now placed at the top.
- **Apps opened from the island didn't start** on some Linux systems (OpenHop's own libraries leaked into them, e.g. from the AppImage).
- **OpenHop not working after the computers were switched off and on**: if it can't start right away (the desktop or network isn't ready yet), it keeps trying, and the start-at-login entry is refreshed every time, so it points at the current copy of the app.

### Changed
- **Shortcuts without letters**: Ctrl+Alt+Space (island) and Ctrl+Alt+Shift+Space (keep the pointer here) instead of Ctrl+Alt+V, O and L, which clashed with AltGr characters (ó, ł…) and with Paste Special. With the island open, H, C, S and O switch tabs.
- **Find My Pointer is removed** (the button, the tray item and shaking the mouse).


## v0.8.0

**Update every computer** (protocol 10). v0.7.0 was never published; its changes are part of this release.

### Added
- **Send with OpenHop** in the right-click menu of Explorer (and its **Send to** menu), Finder (a Quick Action), Files, Dolphin, Nemo, Thunar and Caja. Choose a computer, **All Computers** or **Put on the Shelf**; OpenHop doesn't have to be open. The menu keeps itself up to date with your computers.
- **Clipboard history** for every computer, in the island's **Clipboard** tab or with **Ctrl+Alt+V**: search it, copy an item again with a click or Enter, pin items to keep them.
- **The shelf**: drop files on the island to keep them reachable from every computer; click an item from another computer to copy it here.
- **Drop files on the island** to send them: while you drag, it opens with your computers as targets.
- **Open apps on any computer** (island **Open** tab, **Ctrl+Alt+O**): search the apps of every computer and open one where it lives; the pointer goes there.
- **Arrange by moving the mouse**: push the pointer toward each computer in turn instead of dragging screens.
- Click another computer in the island's **Home** tab to move the pointer there.

### Fixed
- A computer that joins now sees the others' status, apps and shelf straight away, instead of after up to half a minute.


## v0.7.0

**Update every computer** (protocol 9).

### Added
- **The island.** A small black pill at the top of the screen (around the notch on a MacBook, under the top bar on Linux) shows where the pointer is and live hints: Focus on, a computer running low, files on their way. Hover it or press **Ctrl+Alt+Space** and it springs open into the **Control Center**:
  - **Focus** for every computer at once (Do Not Disturb). Switching Do Not Disturb on by hand on one computer does the same.
  - **Find pointer**: rings close in on the pointer, on whichever screen it's on. Shaking the mouse does the same.
  - **Lock all** and **Sleep all**. Locking one computer locks the others; unlocking one wakes the others' displays.
  - Every computer's **battery and storage** at a glance, and which one has the pointer.
  - The **windows of your other computers**: click one to open it here (this replaces the separate window dock).
- **"Plug it in" warnings**: when a laptop drops to 20%, 10% and 5%, a notice appears on the screen you're using, whichever computer that is.
- **Live activities**: notifications (files received, links copied) now appear in the island instead of the corner.
- **Shortcuts**: Ctrl+Alt+Shift+arrow keys jump to the next screen that way; Ctrl+Alt+Shift+L keeps the pointer on the screen it's on (press again to release). They work from any computer's keyboard.
- **Game guard**: while a full-screen game or video is in front, the pointer doesn't slip off the screen edge and the island hides.
- **Edge comfort**: the pointer rests a moment against an edge before hopping, corners never hop, and pushing past another computer's edge needs a little push.
- The tray menu has Control Center, Focus, Find My Pointer and Lock All.
- The main window shows **Your Computers** with battery and storage, a **Focus** button, and a sliding tab control.

## v0.6.0

**Update every computer** (protocol 8).

### Added
- **Every computer controls every other.** No more *Control Others* / *Be Controlled*: move any computer's pointer off a screen edge and it carries on onto the next screen with that computer's keyboard. A laptop's touchpad can go to the desktop, and the desktop's mouse to the laptop. Whichever mouse you touch takes over.
- **One pointer.** A screen the pointer has left hides its own pointer until its own mouse or touchpad moves.
- **Live windows maximize like a native app**: the window's own maximize button (or a double click on its title bar) fills the screen it's shown on, and the app lays itself out for that size. Restore works the same way.
- Arrange the screens from any computer; every computer shows the pairing code.

### Fixed
- **Dragging a live window back** didn't work on some setups: OpenHop now uses the mouse button it pressed itself instead of asking the system.
- **Keys and clicks waited behind live window pictures.** Pictures are sent in small pieces and each connection keeps only a short queue of unsent data, so typing stays instant while a window updates.
- **Scrolling a live window** is smoother: scroll steps are combined, and big changes are sent quickly first and sharp a moment later.

### Changed
- Pairing: tap a computer in Nearby and type its code; the computer you type the code on joins it. *Forget* on a joined computer makes it stand alone again. With a shared passphrase instead of pairing, computers agree among themselves.
- A computer whose keyboard and mouse can't be captured (Wayland) can still have its screen used by the others.

## v0.5.0

**Update every computer** (protocol 6).

### Changed
- **Live windows look and act like the real window.** They show the window's own title bar and borders, with no second frame around them. Drag the title bar to move it, click its buttons, drag an edge to resize it.
- **Drag a live window back.** Carry it by its title bar off the screen edge and it goes home (still following your mouse there), or on to another computer.
- **Clicks in live windows work** when the window belongs to a Linux computer sharing its keyboard and mouse. Before, the first click could leave that computer's mouse stuck for up to 20 seconds.
- **Typing on other computers is instant on Wi-Fi.** Wi-Fi adapters doze between packets to save power and held keystrokes for up to a few hundred milliseconds; OpenHop now keeps the connection awake while you use another computer, and the Linux installer turns Wi-Fi power saving off (NetworkManager).
- **Typing into a live window goes straight to the real window** from the moment it opens (it sometimes went through the slow path and dropped letters).
- **Connect once.** OpenHop remembers that it's on: it starts by itself at sign-in, keeps running with its window closed, and stays on after restarts until you switch it off in its window or tray menu (*Turn OpenHop Off*).
- **No more toggles.** ⌃/⌘ swapping, clipboard and files, notifications, Wake-on-LAN, dragging windows across, dark mode and Do Not Disturb sync, best picture quality and starting at sign-in are always on. Only the transfer **Speed Limit** remains. Settings now have **General** and **Look** tabs.
- **The port is automatic.** If an older OpenHop holds it, that copy is closed and the port taken over; if another program has it, OpenHop quietly uses the next free one. The Port field is gone.
- **Light and dark follow your computer's setting** (no separate switch).
- The Nearby radar shows only the blue pulsing circles.

### Removed
- Battery saver: everything works the same on battery.
- Arrival sounds and their volume.

## v0.4.1

**Update every computer** (protocol 5).

### Changed
- **Live windows are much faster.** Only the parts of a window that change are sent (typing a letter sends a few hundred bytes instead of the whole window), pictures are taken through shared memory on Linux, compressed with a faster encoder, and up to two updates travel at once. Right after a click or key press OpenHop looks for the change immediately.
- **A window you drag (or open) on another computer moves there.** The original is hidden on its own computer (it keeps running so you can use it) and comes back when you close it on the other side. Windows and Linux; macOS doesn't allow it.
- **Live windows look like the real thing**: same size as the original, its own title, sharp text (full colour detail), no grey bars. Resizing it resizes the real window, and the other way round.
- **A new Nearby radar**: device icons, soft sonar waves, and a moving line to the computers you're connected to.
- The **Address** shown for pairing leaves out container and virtual machine networks (Docker's 172.x addresses).

## v0.4.0

**Update every computer.** v0.4 uses protocol 4.

### Added
- **Live windows from any computer.** Press **Ctrl+Alt+Space** (or use the tray menu) for a dock that lists the open windows of every connected computer. Click one to open it live on the computer you're at: it updates as it changes, and your clicks, scrolling and typing go to the real window. Dragging a window by its title bar off the screen edge does the same, opening it under your pointer on the other computer.
- **Dark mode sync**: switching dark mode on one computer switches the others.
- **Do Not Disturb sync**: while one computer is presenting, in a full-screen call or in Do Not Disturb, the others hold their notifications too.
- **Battery saver**: live windows pause on a laptop below 20% that isn't charging.
- **Arrival sounds** (swoosh, pop or chime, with volume) and a **landing animation** when files or windows arrive.
- **Themes**: light, dark or automatic, and six accent colours.
- **Open at Login** (on by default): OpenHop starts in the background when you sign in. Closing the window always keeps it running in the tray.
- `openhop windows` lists this computer's windows (and can save a picture of one).

### Changed
- Linux: while a live window of this computer is focused on another one, your keyboard types straight into the real window.

## v0.3.3

### Fixed
- **Linux: dragging a file from the Files app (Nautilus) stopped at the screen edge.** The file manager keeps hold of the mouse during a drag (and newer versions ignore the Escape key OpenHop used to cancel it), so OpenHop couldn't take over the pointer. OpenHop now follows the pointer itself while the drag is carried to the other computer, behind an invisible window that refuses drops, so letting go drops the files on the other computer and nothing is dropped locally. Tested with GNOME Files 46.

## v0.3.2

Compatible with v0.3.x. Update every computer: the fixes are on the receiving side.

### Fixed
- **Copying an image or a video pasted its path on the other computer.** The receiving computer only put a file reference on its clipboard, which many apps paste as a path. A received file now goes on the clipboard in every format the system's apps expect (Ubuntu Files/Nautilus, Caja and Nemo need `x-special/gnome-copied-files`; Windows Explorer gets a proper copy). A copied picture file is also put on the clipboard **as the picture itself**, so it pastes into chats, documents and image editors.
- Copied files weren't picked up from file managers that end the list with a NUL byte (PCManFM/libfm).
- Copying an image in a browser could send the image's URL instead of the image.
- Linux: big clipboard images are sent and received with the X11 INCR protocol, and every image format (PNG, JPEG, BMP, GIF, WebP, TIFF) is understood.

### Changed
- **Drag & drop drops into the app under the pointer** on Linux (X11) and Windows, with the files' own names, just like a local drag. Elsewhere, or when nothing accepts the drop, the files are saved to Downloads › OpenHop and put on the clipboard to paste.
- Linux (Wayland): dragging files *from* a Wayland app is now detected.

### Added
- `openhop-app --clipboard` (or `openhop clipboard` with the CLI) saves a report of what's on the clipboard and what OpenHop would send, for troubleshooting.

## v0.3.1

Compatible with v0.3.0 (same protocol), but update every computer to get the fixes.

### Fixed
- **"Port 24850 is in use" on the host.** Starting OpenHop now closes any older copy still running in the background (single-instance protection can't see copies from earlier versions). If another program holds the port, the host falls back to the next free port and announces it, so clients still find it.
- **Hosts and clients didn't show up for pairing.** This followed from the host failing to start. The Linux installers now also open the firewall (ufw/firewalld) for discovery and connections.
- The window layout: the settings column on the left scrolls on its own, and the right side (status, radar, arrangement) stays put.

### Added
- **Nearby radar.** Computers running OpenHop appear on an animated radar, Xender/AirDrop style. Tap one to pair.
- **Connect by address.** If discovery is blocked, pair by typing the host's address (shown on the host under *Pair a Computer*) and code. CLI: `openhop client --server ADDR --pair CODE`.

## v0.3.0

**Update every computer.** v0.3 uses protocol 3, so it can't connect to v0.2 or earlier.

### Added
- **AirDrop-style pairing.** The host shows a 6-digit code; on the other computer, click **Pair** next to it and type the code. A per-device 256-bit key is saved on both sides, so no shared passphrase is needed (it still works if you prefer one). The code changes after use, and five wrong codes pause pairing for a minute.
- **No router needed.** Discovery and connections work on every network interface over IPv4 and IPv6 link-local, so two computers joined by an Ethernet, USB-C or Thunderbolt cable connect directly while each keeps its own Wi-Fi. They're shown with a **Cable** badge.
- **Transfer speed limit** for file and image transfers.
- **Check for Updates**: automatic daily check, plus one-click download and install of the right installer (.exe, .dmg, .deb, .rpm or AppImage).
- CLI: `openhop client --pair CODE`, `openhop paired [--forget NAME]`; the server prints its pairing code.

### Fixed
- **The on/off switch could fail with "port 24850 is busy".** Restarting (toggling, saving settings) now waits for the old listener to close, reuses the port immediately, and retries briefly.
- Only one copy of the app can run; opening it again brings the existing window forward.
- Saving settings in the window no longer overwrites things the engine saved meanwhile (pairings, arrangement, Wake-on-LAN details).


## v0.2.0

**Update every computer.** v0.2 uses a new protocol, so v0.1 and v0.2 computers can't connect to each other.

### Fixed
- **Switching to another computer could get stuck until you reconnected.** A computer that stopped reading (asleep, Wi-Fi napping, or a big clipboard image on slow Wi-Fi) could freeze the server's engine. When it reconnected it was also renamed (e.g. `laptop (192.168.1.5)`) and lost its place in the arrangement. Each connection now has its own writer with a priority lane for mouse and keyboard, write timeouts drop stalled computers within seconds, and a reconnect replaces the old session and keeps its position.
- Copying a file pasted its *path* on the other computer. It now pastes the file itself.
- Windows: input hooks that Windows silently removes are detected and reinstalled.
- If the mouse and keyboard can't be captured (e.g. another app holds a grab), OpenHop stays on the current computer instead of getting into a half-switched state.

### Added
- Copy & paste of files, folders and videos between any computers (client to client relays through the server). Big copies are sent when the pointer arrives.
- Drag & drop files across screens, in any direction.
- iOS-style notifications with actions: **Open**, **Show in folder**, and **Open** for links copied on another computer.
- Wake-on-LAN: move toward a sleeping computer to wake it.
- Transfers list with progress, and new switches for notifications and Wake-on-LAN.
- Large clipboard images are sent in pieces, so they never delay the pointer.

## v0.1.0
- First release: mouse and keyboard sharing across Windows, macOS and Linux, text and image clipboard sync, Noise encryption, LAN discovery, Apple-style app, one-line installers.
