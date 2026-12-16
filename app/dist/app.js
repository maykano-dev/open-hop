"use strict";

const SERVER = "@server";
const OS_LABEL = { Windows: "Windows", MacOs: "macOS", Linux: "Linux", Other: "Other" };
const $ = (id) => document.getElementById(id);

// In the desktop app this is Tauri's IPC; in a plain browser a demo mock (for UI work).
const invoke = window.__TAURI__ ? window.__TAURI__.core.invoke : mockInvoke();

let snap = null;      // last snapshot from the backend
let form = null;      // editable copy of the config
let dirty = false;
let dragging = null;
let learning = null;  // arranging by moving the mouse

// ------------------------------------------------------------------ helpers

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "style") n.style.cssText = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) n.append(k);
  return n;
}

function setDirty(v) {
  dirty = v;
  $("save").disabled = !v;
  $("saveNote").textContent = v && snap?.status?.running ? "Saving briefly restarts sharing." : "";
}

// ------------------------------------------------------------------ settings form

function fillForm(cfg) {
  form = structuredClone(cfg);
  $("name").value = form.name;
  $("passphrase").value = form.passphrase;
  $("serverAddr").value = form.server_addr || "";
  $("speed").value = String(form.transfer_limit_mbps || 0);
  renderRole();
  fillPrefs(cfg);
}

// ------------------------------------------------------------------ instant settings

const PREF_ACCENTS = ["blue", "purple", "pink", "orange", "green", "graphite"];

function fillPrefs(cfg) {
  renderLook(cfg.ui_accent);
  for (const box of document.querySelectorAll("#perms input[data-pref], #tuneGroup input[data-pref]")) {
    const k = box.dataset.pref;
    box.checked = k === "invert_scroll" ? !!cfg[k] : cfg[k] !== false;
  }
  const sp = typeof cfg.pointer_speed === "number" ? cfg.pointer_speed : 1.0;
  $("pointerSpeed").value = String(sp);
  $("pointerSpeedVal").textContent = `${sp.toFixed(2)}×`;
  const dw = typeof cfg.edge_dwell_ms === "number" ? cfg.edge_dwell_ms : 0;
  $("edgeDwell").value = String(dw);
  $("edgeDwellVal").textContent = `${dw} ms`;
  const pu = typeof cfg.edge_push === "number" ? cfg.edge_push : 0;
  $("edgePush").value = String(pu);
  $("edgePushVal").textContent = `${pu} px`;
}
// Sharing & pointer switches apply at once.
for (const box of document.querySelectorAll("#perms input[data-pref], #tuneGroup input[data-pref]")) {
  box.addEventListener("change", () => setPref({ [box.dataset.pref]: box.checked }));
}
function bindRange(id, valId, pref, fmt, parse) {
  const input = $(id);
  input.addEventListener("input", () => { $(valId).textContent = fmt(parse(input.value)); });
  input.addEventListener("change", () => {
    const v = parse(input.value);
    $(valId).textContent = fmt(v);
    setPref({ [pref]: v });
  });
}
bindRange("pointerSpeed", "pointerSpeedVal", "pointer_speed", (v) => `${v.toFixed(2)}×`, (s) => Math.round(parseFloat(s) * 100) / 100);
bindRange("edgeDwell", "edgeDwellVal", "edge_dwell_ms", (v) => `${v} ms`, (s) => parseInt(s, 10) || 0);
bindRange("edgePush", "edgePushVal", "edge_push", (v) => `${v} px`, (s) => parseInt(s, 10) || 0);

function renderLook(accent) {
  const box = $("accents");
  if (!box.children.length) {
    for (const a of PREF_ACCENTS) {
      const col = window.OpenHopTheme.ACCENTS[a][0];
      box.append(el("button", { type: "button", role: "radio", "aria-label": a, title: a[0].toUpperCase() + a.slice(1), style: `background:${col}`, "data-accent": a,
        onclick: () => setPref({ ui_accent: a }) }));
    }
  }
  for (const b of box.children) b.setAttribute("aria-checked", String(b.dataset.accent === accent));
  window.OpenHopTheme.apply(null, accent, snap ? snap.system_dark : undefined);
}

async function setPref(patch) {
  Object.assign(form, patch);
  if (snap) Object.assign(snap.config, patch);
  renderLook(form.ui_accent);
  try { await invoke("update_prefs", { prefs: patch }); } catch (e) { showBanner(String(e)); }
}

$("openDock").addEventListener("click", () => invoke("dock_toggle"));
$("resetInput").addEventListener("click", async () => {
  try {
    await invoke("reset_input");
    await refresh();
  } catch (e) {
    showBanner(String(e));
  }
});

// General | Look tabs (the selected background slides across).
for (const [i, t] of [...document.querySelectorAll("#tabs button")].entries()) {
  t.addEventListener("click", () => {
    $("tabs").style.setProperty("--tab", i);
    for (const o of document.querySelectorAll("#tabs button")) {
      const on = o === t;
      o.classList.toggle("on", on);
      o.setAttribute("aria-selected", String(on));
      $("pane-" + o.dataset.tab).hidden = !on;
    }
  });
}

// Every computer can use the others' screens. Internally one of them keeps
// the group together (the "hub": the others connect to it); that's decided
// when computers are paired, not chosen here.
function renderRole() {
  const role = snap?.status?.role || form.role;
  document.body.classList.toggle("role-server", role === "server");
  document.body.classList.toggle("role-client", role === "client");
}

function readForm() {
  form.name = $("name").value.trim() || form.name;
  form.passphrase = $("passphrase").value;
  form.server_addr = $("serverAddr").value.trim() || null;
  form.transfer_limit_mbps = parseInt($("speed").value, 10) || 0;
}

for (const id of ["name", "passphrase", "serverAddr", "speed"]) {
  $(id).addEventListener("input", () => { readForm(); setDirty(true); });
}
$("reveal").addEventListener("click", () => {
  const p = $("passphrase");
  const show = p.type === "password";
  p.type = show ? "text" : "password";
  $("reveal").textContent = show ? "Hide" : "Show";
});

$("save").addEventListener("click", async () => {
  readForm();
  try {
    await invoke("save_config", { config: form, restart: true });
    setDirty(false);
    await refresh();
  } catch (e) {
    showBanner(String(e));
  }
});

$("power").addEventListener("change", async () => {
  try {
    if (snap?.status?.running) {
      await invoke("stop");
    } else {
      if (dirty) {
        readForm();
        await invoke("save_config", { config: form, restart: false });
        setDirty(false);
      }
      await invoke("start");
    }
  } catch (e) {
    showBanner(String(e));
  }
  await refresh();
});

// ------------------------------------------------------------------ banner

function showBanner(text, action) {
  const b = $("banner");
  b.replaceChildren(text);
  if (action) b.append(el("button", { class: "link", onclick: action.run }, action.label));
  b.hidden = false;
}

function renderBanner() {
  const s = snap;
  if (s.permission) {
    return showBanner(s.permission, { label: "Open settings", run: () => invoke("request_permission") });
  }
  const err = s.error || s.status?.error;
  if (err) return showBanner(err);
  if (s.wayland && !s.wayland_ready) {
    return showBanner("This Linux desktop runs Wayland. To share this computer's keyboard and mouse with others, add your user to the 'input' group (re-install OpenHop or log out and back in once so input permissions apply).");
  }
  $("banner").hidden = true;
}

// ------------------------------------------------------------------ layout grid

function placeIn(layout, name, x, y) {
  // Mirrors Layout::place in Rust: dropping onto an occupied cell swaps.
  if (name === SERVER || (x === 0 && y === 0)) return layout;
  const screens = layout.screens.filter((s) => s.name !== name);
  const old = layout.screens.find((s) => s.name === name);
  const i = screens.findIndex((s) => s.x === x && s.y === y);
  if (i >= 0) {
    const d = screens.splice(i, 1)[0];
    if (old) screens.push({ name: d.name, x: old.x, y: old.y });
  }
  screens.push({ name, x, y });
  return { screens };
}

function renderGrid() {
  const st = snap.status;
  const layout = st ? st.layout : form.layout;
  const peers = new Map((st?.peers || []).map((p) => [p.name, p]));
  const cells = [{ name: SERVER, x: 0, y: 0 }, ...layout.screens];
  const xs = cells.map((c) => c.x), ys = cells.map((c) => c.y);
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1;
  const y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;

  const grid = $("grid");
  grid.style.gridTemplateColumns = `repeat(${x1 - x0 + 1}, minmax(56px, var(--cellw)))`;
  grid.replaceChildren();
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cell = el("div", { class: "cell" });
      cell.dataset.x = x; cell.dataset.y = y;
      const who = cells.find((c) => c.x === x && c.y === y);
      if (who) cell.append(tile(who.name, peers, st));
      grid.append(cell);
    }
  }
}

function tile(name, peers, st) {
  // On a computer that joined another one's group, the arrangement is the
  // hub's: the hub sits at the centre (SERVER) and this computer is a tile.
  const joined = st?.role === "client";
  const hub = joined ? (st.hub || st.peers?.[0]?.name || "") : "";
  const self = joined ? name === form.name : name === SERVER;
  const p = peers.get(name === SERVER ? hub : name);
  const active = st?.running && (joined ? (self && st.active === form.name) : ((self && !st.active) || st.active === name));
  const os = self ? snap.os : p?.os;
  const offline = !joined && !self && !p;
  const cls = ["tile", self ? "self" : "", os ? `os-${os}` : "", offline ? "offline" : "", active && peers.size ? "active" : ""].join(" ");
  const screen = self ? st?.screen : p?.screen;
  const label = self ? `${form.name} (this)` : name === SERVER ? hub : name;
  const t = el("div", { class: cls },
    el("span", { class: "os" }, OS_LABEL[os] || ""),
    active && peers.size ? el("span", { class: "here", title: "Cursor is here" }) : null,
    el("b", {}, label),
    el("small", {}, screen && screen.w ? `${screen.w}×${screen.h}` : (self || joined ? "" : (st?.wakeable || []).includes(name) ? "Asleep" : "Offline")),
  );
  // The hub stays in the middle; everything else can be moved around it.
  if (name !== SERVER) t.addEventListener("pointerdown", (e) => startDrag(e, t, name));
  return t;
}

function startDrag(e, t, name) {
  e.preventDefault();
  const ghost = t.cloneNode(true);
  ghost.classList.add("dragging");
  document.body.append(ghost);
  t.style.opacity = "0.25";
  dragging = { name, ghost, over: null };
  $("grid").classList.add("drag-on");
  const move = (ev) => {
    ghost.style.left = `${ev.clientX - 70}px`;
    ghost.style.top = `${ev.clientY - 44}px`;
    const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".cell");
    if (dragging.over && dragging.over !== under) dragging.over.classList.remove("drop");
    if (under) under.classList.add("drop");
    dragging.over = under;
  };
  const up = async () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    ghost.remove();
    $("grid").classList.remove("drag-on");
    const target = dragging.over;
    dragging = null;
    if (target) {
      target.classList.remove("drop");
      const x = +target.dataset.x, y = +target.dataset.y;
      const st = snap.status;
      const current = st ? st.layout : form.layout;
      const next = placeIn(current, name, x, y);
      form.layout = next;
      if (st) st.layout = next;
      try { await invoke("set_layout", { layout: next }); } catch (err) { showBanner(String(err)); }
    }
    render();
  };
  move(e);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

// ------------------------------------------------------------------ status

function renderStatus() {
  const st = snap.status;
  const running = !!st?.running;
  $("power").checked = running;
  const dot = $("statusDot");
  dot.className = "dot " + (running ? (st.peers.length ? "on" : "busy") : "");
  $("statusText").textContent = running ? st.message : "Off";

  $("grid").hidden = false;
  $("clientView").hidden = true;
  $("stageTitle").textContent = "Arrangement";
  if (!learning) $("stageHint").textContent = "Drag screens to match where they sit on your desk. Then move any computer's pointer off an edge to hop across, with its own keyboard.";
  $("learnBtn").hidden = !(running && st.peers.length);
  renderRole();
}

function renderNearby() {
  const list = $("nearby");
  const st = snap.status;
  const items = st?.discovered || [];
  const connected = new Set((st?.peers || []).map((p) => p.name));
  const paired = new Set((st?.paired || []).map((p) => p.device));
  list.replaceChildren();
  if (!st?.running) {
    list.append(el("div", { class: "item empty" }, "Turn on OpenHop to look for other computers."));
    return;
  }
  if (st.needs_pairing) {
    list.append(el("div", { class: "hint-row" }, "Pick one of your computers, then enter the code it shows."));
  }
  if (!items.length) {
    list.append(el("div", { class: "item empty" }, "Searching… Open OpenHop on your other computers (same network, or joined by a cable)."));
    return;
  }
  const initials = { MacOs: "MAC", Windows: "WIN", Linux: "LNX", Other: "PC" };
  for (const d of items) {
    const live = connected.has(d.name);
    const isPaired = paired.has(d.device);
    let right;
    if (live) {
      right = el("span", { class: "tag live" }, "Connected");
    } else if (d.role === "server" && !isPaired) {
      right = el("button", { class: "pill", onclick: () => openPair(d) }, "Add");
    } else {
      right = el("span", { class: "tag" }, isPaired ? "Paired" : "In another group");
    }
    list.append(el("div", { class: "item" },
      el("span", { class: `icon os-${d.os}` }, initials[d.os] || "PC"),
      el("span", { class: "text" },
        el("b", {}, d.name, d.link === "direct" ? el("span", { class: "badge-direct" }, "Cable") : null),
        el("span", {}, `${OS_LABEL[d.os]} · ${d.link === "direct" ? "direct connection" : d.addr.replace(/:\d+$/, "").replace(/^\[|\]$/g, "")}`)),
      right,
    ));
  }
}

// ------------------------------------------------------------------ nearby radar

let radarKey = "";

const ICONS = {
  laptop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="11" rx="1.6"/><path d="M2 19h20"/></svg>',
  desktop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="1.6"/><path d="M9 20h6M12 16v4"/></svg>',
};
function deviceIcon(os) {
  const span = document.createElement("span");
  span.className = "glyph";
  span.innerHTML = os === "MacOs" ? ICONS.laptop : ICONS.desktop;
  return span.firstChild;
}

function renderRadar() {
  const st = snap.status;
  const radar = $("radar");
  const running = !!st?.running;
  const items = (st?.discovered || []).slice().sort((a, b) => (a.device || a.name).localeCompare(b.device || b.name));
  const connected = new Set((st?.peers || []).map((p) => p.name));
  const paired = new Set((st?.paired || []).map((p) => p.device));
  const isClient = (st?.role || form.role) === "client";
  const state = (d) => connected.has(d.name) ? "live" : paired.has(d.device) ? "paired" : d.role === "server" ? "pair" : "seen";
  const w = radar.clientWidth || 600;
  const key = JSON.stringify([running, isClient, form.name, snap.os, w, items.map((d) => [d.device, d.name, d.os, d.role, state(d)])]);
  if (key === radarKey) return;
  radarKey = key;
  radar.classList.toggle("idle", !running);
  radar.querySelectorAll(".peer, .me, .caption, svg.links").forEach((n) => n.remove());
  const h = 300, cx = w / 2, cy = h * 0.46;
  const me = el("div", { class: "me", style: `top:${cy}px` }, el("div", { class: "avatar" }, deviceIcon(snap.os)), el("span", {}, form.name || "This computer"));
  radar.append(me);
  const n = items.length;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "links");
  radar.append(svg);
  items.forEach((d, i) => {
    // Spread around the orbit, starting top-right; alternate rings when busy.
    const ring = n > 5 ? (i % 2 ? 132 : 86) : 116;
    const angle = (-60 + (360 / Math.max(n, 1)) * i) * Math.PI / 180;
    const x = cx + Math.cos(angle) * ring * 1.3;
    // Keep names and buttons inside the card.
    const y = Math.max(46, Math.min(h - 78, cy + Math.sin(angle) * ring * 0.78));
    const s = state(d);
    const label = s === "live" ? "Connected" : s === "paired" ? "Paired" : s === "pair" ? "Tap to connect" : d.role === "server" ? "Sharing" : "Nearby";
    const node = el(s === "pair" ? "button" : "div", {
      class: `peer os-${d.os} ${s}${s === "pair" ? " can-pair" : ""}`,
      style: `left:${Math.round(x)}px;top:${Math.round(y)}px;animation-delay:${i * 70}ms`,
      title: `${d.name} · ${OS_LABEL[d.os] || ""}`,
    },
      el("div", { class: "avatar" }, deviceIcon(d.os)),
      el("span", { class: "nm" }, d.name),
      el("span", { class: "st" + (s === "pair" ? " cta" : "") }, label));
    if (s === "pair") node.addEventListener("click", () => openPair(d));
    radar.append(node);
    if (s === "live") {
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      // From this computer's edge to the other one's.
      const dx = x - cx, dy = y - cy, len = Math.hypot(dx, dy) || 1;
      line.setAttribute("x1", cx + dx / len * 40); line.setAttribute("y1", cy + dy / len * 40);
      line.setAttribute("x2", x - dx / len * 34); line.setAttribute("y2", y - dy / len * 34);
      svg.append(line);
    }
  });
  const caption = !running ? "Turn on OpenHop to look for computers nearby."
    : n === 0 ? "Looking for computers nearby… Open OpenHop on your other computers."
    : st.needs_pairing ? "Tap one of your computers to connect."
    : "";
  if (caption) radar.append(el("div", { class: "caption" }, caption));
}
window.addEventListener("resize", () => { radarKey = ""; if (snap) renderRadar(); });

// ------------------------------------------------------------------ pairing

let pairing = null; // the discovered server being paired with

function openPair(d) {
  pairing = { device: d ? d.device : null, name: d ? d.name : null, byAddr: !d, sent: false, peers0: (snap.status?.peers || []).length };
  $("pairTitle").textContent = d ? `Pair with ${d.name}` : "Connect by Address";
  $("pairText").textContent = d
    ? `Enter the 6-digit code shown in OpenHop on ${d.name}.`
    : "On the other computer, OpenHop shows its address and a 6-digit code under Add a Computer.";
  for (const id of ["addrInput", "addrLabel", "codeLabel"]) $(id).hidden = !!d;
  $("addrInput").value = snap.config?.server_addr || "";
  $("pairInput").value = "";
  $("pairError").textContent = "";
  $("pairGo").disabled = false;
  $("pairGo").textContent = d ? "Pair" : "Connect";
  $("pairSheet").hidden = false;
  setTimeout(() => (d ? $("pairInput") : $("addrInput")).focus(), 50);
}

function closePair() {
  pairing = null;
  $("pairSheet").hidden = true;
}

async function submitPair() {
  const code = $("pairInput").value.replace(/\D/g, "");
  const addr = $("addrInput").value.trim();
  if (pairing.byAddr && !addr) {
    $("pairError").textContent = "Type the address shown on the other computer.";
    return;
  }
  if (code.length !== 6) {
    $("pairError").textContent = "The code has 6 digits.";
    return;
  }
  $("pairError").textContent = "";
  $("pairGo").disabled = true;
  $("pairGo").textContent = pairing.byAddr ? "Connecting…" : "Pairing…";
  pairing.sent = true;
  pairing.at = Date.now();
  try {
    if (pairing.byAddr) await invoke("pair_addr", { addr, code });
    else await invoke("pair", { device: pairing.device, code });
  } catch (e) {
    $("pairError").textContent = String(e);
    $("pairGo").disabled = false;
    $("pairGo").textContent = pairing.byAddr ? "Connect" : "Pair";
  }
}

$("pairCancel").addEventListener("click", closePair);
$("pairGo").addEventListener("click", submitPair);
$("byAddr").addEventListener("click", () => openPair(null));
// Arrange by moving the mouse: push the pointer toward each computer in turn.
$("learnBtn").addEventListener("click", async () => {
  try {
    await invoke("learn_layout");
    $("stageHint").textContent = "Push the pointer against the edge of this screen on the side where the computer named at the top of the screen stands. Repeat for each one.";
    clearTimeout(learning);
    learning = setTimeout(() => { learning = null; renderStatus(); }, 45000);
  } catch (e) {
    $("stageHint").textContent = String(e);
  }
});
for (const id of ["pairInput", "addrInput"]) {
  $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") submitPair(); if (e.key === "Escape") closePair(); });
}
$("pairInput").addEventListener("input", () => {
  const d = $("pairInput").value.replace(/\D/g, "").slice(0, 6);
  $("pairInput").value = d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
});

function renderPairing() {
  const st = snap.status;
  const code = st?.pairing_code;
  $("pairCode").textContent = code ? `${code.slice(0, 3)} ${code.slice(3)}` : "––– –––";
  const pairedList = st?.paired || [];
  $("pairedBlock").hidden = !pairedList.length;
  const box = $("pairedList");
  box.replaceChildren();
  for (const p of pairedList) {
    box.append(el("div", { class: "row" },
      el("span", { class: "label" }, p.name),
      el("button", { class: "link", onclick: async () => { await invoke("forget", { device: p.device }); refresh(); } }, "Forget"),
    ));
  }
  const joined = st?.role === "client";
  const hub = st?.hub || st?.peers?.[0]?.name;
  $("myAddr").textContent = joined ? (st.peers?.[0]?.addr || "–") : ((st?.addresses || []).join(", ") || "–");
  $("pairHint").textContent = joined && hub
    ? `On the new computer, open OpenHop, tap ${hub} in Nearby and type this code.`
    : "On the other computer, open OpenHop, tap this computer in Nearby and type this code.";
  // Follow a pairing attempt in progress.
  if (pairing?.sent && st) {
    const done = pairing.byAddr
      ? (st.peers || []).length > 0 && !st.pairing_with && Date.now() - pairing.at > 800
      : pairedList.some((p) => p.device === pairing.device);
    if (done) {
      closePair();
    } else if (st.pair_error && !st.pairing_with && Date.now() - pairing.at > 800) {
      $("pairError").textContent = st.pair_error;
      $("pairGo").disabled = false;
      $("pairGo").textContent = pairing.byAddr ? "Connect" : "Pair";
      pairing.sent = false;
    }
  }
}

// ------------------------------------------------------------------ updates

$("updateBtn").addEventListener("click", async () => { await invoke("update_check"); refresh(); });
$("installBtn").addEventListener("click", async () => { await invoke("update_install"); refresh(); });

function renderUpdate() {
  const u = snap.update || {};
  $("version").textContent = snap.version || "";
  const row = $("updateRow");
  const note = $("updateNote");
  row.hidden = true;
  note.textContent = "";
  $("updateBtn").disabled = u.phase === "checking" || u.phase === "downloading" || u.phase === "installing";
  switch (u.phase) {
    case "checking": note.textContent = "Checking…"; break;
    case "current": note.textContent = "You're up to date."; break;
    case "available":
      row.hidden = false;
      $("updateText").textContent = `Version ${u.latest} is available`;
      $("installBtn").disabled = false;
      note.textContent = "Update every computer to the same version.";
      break;
    case "downloading":
      row.hidden = false;
      $("updateText").textContent = `Downloading ${u.latest || ""}… ${Math.round((u.progress || 0) * 100)}%`;
      $("installBtn").disabled = true;
      break;
    case "installing":
      row.hidden = false;
      $("updateText").textContent = "Installing… OpenHop will reopen.";
      $("installBtn").disabled = true;
      break;
    case "error": note.textContent = u.message || "Update failed."; break;
  }
}

function fmtBytes(b) {
  if (b >= 1 << 30) return (b / (1 << 30)).toFixed(1) + " GB";
  if (b >= 1 << 20) return (b / (1 << 20)).toFixed(1) + " MB";
  if (b >= 1 << 10) return Math.round(b / 1024) + " KB";
  return b + " B";
}

function renderTransfers() {
  const items = (snap.status?.transfers || []).slice(-5).reverse();
  $("transfersBlock").hidden = !items.length;
  const box = $("transfers");
  box.replaceChildren();
  for (const t of items) {
    const pct = t.total ? Math.min(100, Math.round((t.done / t.total) * 100)) : 100;
    const state = t.error ? "Failed" : t.finished ? "Done" : `${pct}%`;
    const bar = el("div", { class: "bar" }, el("span", { style: `width:${t.error ? 100 : pct}%` }));
    if (t.error) bar.classList.add("err");
    else if (t.finished) bar.classList.add("ok");
    box.append(el("div", { class: "item transfer" },
      el("span", { class: "icon file" }, "⇣"),
      el("span", { class: "text" },
        el("b", {}, t.label),
        el("span", {}, t.error ? t.error : `From ${t.peer} · ${fmtBytes(t.total)}`),
        bar),
      el("span", { class: "tag" + (t.finished && !t.error ? " live" : "") }, state),
    ));
  }
}

function render() {
  if (!snap) return;
  renderTransfers();
  renderPairing();
  renderUpdate();
  renderRadar();
  renderBanner();
  renderStatus();
  if (!dragging) renderGrid();
  renderProfiles();
  renderDiagnostics();
  renderPeerTune();
  renderNearby();
}

// ------------------------------------------------------------------ desk profiles

let profilesKey = "";
function renderProfiles() {
  const profiles = snap.config?.profiles || {};
  const names = Object.keys(profiles).sort();
  const key = JSON.stringify(names);
  if (key === profilesKey) return;
  profilesKey = key;
  const box = $("profileChips");
  box.replaceChildren();
  for (const name of names) {
    box.append(el("span", { class: "profile-chip" },
      el("button", { type: "button", title: `Apply desk profile "${name}"`, onclick: async () => {
        try {
          const layout = await invoke("apply_profile", { name });
          if (layout) {
            form.layout = layout;
            if (snap?.status) snap.status.layout = layout;
          }
          await refresh();
        } catch (e) { showBanner(String(e)); }
      } }, name),
      el("button", { type: "button", class: "del", title: `Delete "${name}"`, "aria-label": `Delete ${name}`, onclick: async () => {
        try { await invoke("delete_profile", { name }); await refresh(); } catch (e) { showBanner(String(e)); }
      } }, "×"),
    ));
  }
}

async function saveCurrentProfile() {
  const input = $("profileName");
  const name = input.value.trim();
  if (!name) { input.focus(); return; }
  try {
    const layout = snap?.status?.layout || form?.layout || null;
    await invoke("save_profile", { name, layout });
    input.value = "";
    profilesKey = "";
    await refresh();
  } catch (e) { showBanner(String(e)); }
}
$("profileSaveBtn").addEventListener("click", saveCurrentProfile);
$("profileName").addEventListener("keydown", (e) => { if (e.key === "Enter") saveCurrentProfile(); });

// ------------------------------------------------------------------ live diagnostics & DDC/CI

const DDC_OPTIONS = [
  [0, "Off"],
  [0x11, "HDMI 1"],
  [0x12, "HDMI 2"],
  [0x0f, "DisplayPort 1"],
  [0x10, "DisplayPort 2"],
  [0x1b, "USB-C"],
  [0x03, "DVI 1"],
  [0x01, "VGA 1"],
];
const SPEED_OPTIONS = [
  [0, "Default"],
  [0.5, "0.50×"],
  [0.75, "0.75×"],
  [1.0, "1.00×"],
  [1.25, "1.25×"],
  [1.5, "1.50×"],
  [2.0, "2.00×"],
];

let diagKey = "";
function renderDiagnostics() {
  const st = snap.status;
  const running = !!st?.running;
  const diag = st?.diagnostics || {};
  const peers = st?.peers || [];
  const key = JSON.stringify([running, snap.wayland, snap.wayland_ready, diag, st?.active, peers.map((p) => [p.name, p.rtt_ms, p.link])]);
  if (key === diagKey) return;
  diagKey = key;
  const box = $("diagList");
  box.replaceChildren();
  const capText = !running ? "Off"
    : diag.capture_alive ? (snap.wayland ? "Healthy (Wayland native)" : "Healthy")
    : "Recovering…";
  const capCls = !running ? "" : diag.capture_alive ? "good" : "warn";
  box.append(el("div", { class: "row" },
    el("span", { class: "label" }, "Input Capture"),
    el("span", { class: "diag-val " + capCls }, capText),
  ));
  if (running) {
    const where = st.active || st.name || form?.name || "This computer";
    box.append(el("div", { class: "row" },
      el("span", { class: "label" }, "Active Screen"),
      el("span", { class: "diag-val" + (diag.pinned ? " warn" : "") }, diag.pinned ? `${where} · Pinned` : where),
    ));
    if (diag.blocked_reason) {
      box.append(el("div", { class: "row" },
        el("span", { class: "label" }, "Edge Guard"),
        el("span", { class: "diag-val warn" }, diag.blocked_reason),
      ));
    }
    for (const p of peers) {
      const rtt = typeof p.rtt_ms === "number" ? `${p.rtt_ms} ms` : "measuring…";
      const link = p.link === "direct" ? "Cable" : "Wi-Fi / LAN";
      box.append(el("div", { class: "row" },
        el("span", { class: "label" }, p.name),
        el("span", { class: "diag-val" }, `${rtt} · ${link}`),
      ));
    }
  }
}

let peerTuneKey = "";
function renderPeerTune() {
  const st = snap.status;
  const me = form?.name || st?.name || "This computer";
  const peers = st?.peers || [];
  const names = [me, ...peers.map((p) => p.name).filter((n) => n !== me)];
  const block = $("peerTuneBlock");
  block.hidden = !names.length;
  const speeds = snap.config?.peer_speeds || {};
  const ddcs = snap.config?.ddc_inputs || {};
  const key = JSON.stringify([names, speeds, ddcs]);
  if (key === peerTuneKey) return;
  peerTuneKey = key;
  const box = $("peerTuneList");
  box.replaceChildren();
  for (const name of names) {
    const isMe = name === me;
    const ctrls = el("div", { class: "tune-controls" });
    if (!isMe) {
      const spSel = el("select", { class: "value", title: `Pointer speed on ${name}`, "aria-label": `Pointer speed on ${name}` });
      const curSp = typeof speeds[name] === "number" ? speeds[name] : 0;
      for (const [v, lbl] of SPEED_OPTIONS) {
        const opt = el("option", { value: String(v) }, lbl);
        if (Math.abs(curSp - v) < 0.01) opt.selected = true;
        spSel.append(opt);
      }
      spSel.addEventListener("change", () => {
        const next = { ...(form.peer_speeds || {}) };
        const v = parseFloat(spSel.value) || 0;
        if (v <= 0) delete next[name];
        else next[name] = v;
        setPref({ peer_speeds: next });
      });
      ctrls.append(spSel);
    }
    const ddcSel = el("select", { class: "value", title: `Monitor DDC/CI input for ${name}`, "aria-label": `Monitor input for ${name}` });
    const curDdc = typeof ddcs[name] === "number" ? ddcs[name] : 0;
    for (const [code, lbl] of DDC_OPTIONS) {
      const opt = el("option", { value: String(code) }, lbl);
      if (curDdc === code) opt.selected = true;
      ddcSel.append(opt);
    }
    ddcSel.addEventListener("change", () => {
      const next = { ...(form.ddc_inputs || {}) };
      const code = parseInt(ddcSel.value, 10) || 0;
      if (code <= 0) delete next[name];
      else next[name] = code;
      setPref({ ddc_inputs: next });
    });
    ctrls.append(ddcSel);
    if (isMe && curDdc > 0) {
      ctrls.append(el("button", { type: "button", class: "link", title: "Test switching this monitor now", onclick: () => {
        invoke("test_ddc", { code: curDdc }).catch((e) => showBanner(String(e)));
      } }, "Test"));
    }
    box.append(el("div", { class: "row" },
      el("span", { class: "label" }, isMe ? `${name} (this)` : name),
      ctrls,
    ));
  }
}

async function refresh() {
  try {
    snap = await invoke("snapshot");
  } catch (e) {
    showBanner(String(e));
    return;
  }
  if (!form) fillForm(snap.config);
  else {
    // Instant settings are saved as they change; keep them in step.
    form.ui_accent = snap.config.ui_accent;
    form.profiles = snap.config.profiles || {};
    form.peer_speeds = snap.config.peer_speeds || {};
    form.ddc_inputs = snap.config.ddc_inputs || {};
  }
  window.OpenHopTheme.apply(null, form.ui_accent, snap.system_dark);
  if (form && !dirty) {
    // Pick up layout changes the server made (newly connected computers).
    form.layout = snap.config.layout;
  }
  render();
}

refresh();
setInterval(refresh, 800);

// ------------------------------------------------------------------ your computers and Focus

const PC_ICON = {
  laptop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="11" rx="1.6"/><path d="M2 19h20"/></svg>',
  desktop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="1.6"/><path d="M9 20h6M12 16v4"/></svg>',
};
let overviewKey = "";
let focusOn = false;

function gb(bytes) {
  const g = bytes / 1e9;
  return g >= 1000 ? `${(g / 1000).toFixed(1)} TB` : `${g >= 10 ? Math.round(g) : g.toFixed(1)} GB`;
}

async function refreshOverview() {
  let o;
  try { o = await invoke("overview"); } catch (_) { return; }
  if (!o) return;
  focusOn = o.focus;
  $("focusBtn").classList.toggle("on", o.focus);
  $("focusBtn").querySelector("span").textContent = o.focus ? "Focus on" : "Focus";
  const peerMap = new Map((snap?.status?.peers || []).map((p) => [p.name, p]));
  const key = JSON.stringify([o, (snap?.status?.peers || []).map((p) => [p.name, p.rtt_ms, p.link])]);
  if (key === overviewKey) return;
  overviewKey = key;
  const box = $("pcs");
  box.replaceChildren();
  $("pcsBlock").hidden = (o.computers || []).length < 2;
  for (const c of o.computers || []) {
    const st = c.status || {};
    const p = peerMap.get(c.name);
    const here = (o.active || o.me) === c.name;
    const card = el("div", { class: "pc-card" + (here ? " here" : "") });
    const top = el("div", { class: "top" });
    top.innerHTML = st.battery ? PC_ICON.laptop : PC_ICON.desktop;
    top.append(el("span", {}, c.this ? `${c.name} (this)` : c.name));
    if (p && typeof p.rtt_ms === "number") {
      top.append(el("span", { class: "net-meta" }, p.link === "direct" ? `${p.rtt_ms}ms · Cable` : `${p.rtt_ms}ms`));
    }
    card.append(top);
    const line = el("div", { class: "line" }, here ? el("span", { class: "pointer" }, "Pointer here") : (st.locked ? "Locked" : "Ready"));
    if (st.battery) {
      const [pct, chg] = st.battery;
      const cell = el("span", { class: "cell" + (chg ? " chg" : pct <= 20 ? " low" : "") }, el("i", { style: `width:${Math.max(6, pct)}%` }));
      line.append(el("span", { class: "batt" }, cell, `${pct}%`));
    }
    card.append(line);
    if (st.disk) {
      const [free, total] = st.disk;
      card.append(el("div", { class: "disk" }, el("i", { style: `width:${Math.round((1 - free / Math.max(1, total)) * 100)}%` })));
      card.append(el("small", {}, `${gb(free)} free`));
    }
    box.append(card);
  }
}
$("focusBtn").addEventListener("click", async () => {
  focusOn = !focusOn;
  $("focusBtn").classList.toggle("on", focusOn);
  try { await invoke("island_focus", { on: focusOn }); } catch (e) { showBanner(String(e)); }
  refreshOverview();
});
refreshOverview();
setInterval(refreshOverview, 2000);

// ------------------------------------------------------------------ demo mode

function mockOverview() {
  return { focus: false, me: "desk-pc", active: "macbook", computers: [
    { name: "desk-pc", this: true, status: { battery: null, disk: [412e9, 1000e9], locked: false } },
    { name: "macbook", this: false, status: { battery: [64, true], disk: [128e9, 512e9], locked: false } },
    { name: "ubuntu-box", this: false, status: { battery: [14, false], disk: [38e9, 256e9], locked: true } },
  ] };
}

function mockInvoke() {
  const cfg = {
    name: "desk-pc", role: "server", passphrase: "correct horse", port: 24850, server_addr: null, server_name: null,
    layout: { screens: [{ name: "macbook", x: 1, y: 0 }, { name: "ubuntu-box", x: -1, y: 0 }, { name: "imac", x: 0, y: -1 }] },
    swap_cmd_ctrl: true, clipboard_sync: true, screen: null, linux_backend: "auto",
    notifications: true, wake_on_lan: true, macs: {}, last_ips: {}, download_dir: null,
    transfer_limit_mbps: 50, device_id: "a1", trusted: {}, server_device: null,
    theme_sync: true, dnd_sync: true, stream_quality: "high",
    window_drag: true, ui_accent: "blue", open_at_login: true, enabled: true,
    pointer_speed: 1.0, peer_speeds: {}, invert_scroll: false, edge_dwell_ms: 0, edge_push: 0, game_guard: true,
    profiles: {}, ddc_inputs: {},
  };
  let running = true;
  if (location.search.includes("client")) {
    Object.assign(cfg, { name: "macbook", role: "client", layout: { screens: [] }, passphrase: "", transfer_limit_mbps: 0, notifications: true, wake_on_lan: true });
    return async (cmd, args) => {
      if (cmd === "snapshot") return { config: structuredClone(cfg), os: "MacOs", error: null, permission: null, wayland: false,
        status: running ? { running: true, role: "client", name: "macbook", os: "MacOs", message: "Connected to desk-pc", error: null,
          active: "macbook", peers: [{ name: "desk-pc", os: "Windows", addr: "192.168.1.20", screen: { x: 0, y: 0, w: 0, h: 0 } }],
          discovered: [{ name: "desk-pc", os: "Windows", role: "server", addr: "192.168.1.20:24850", device: "d1", link: "network" },
                       { name: "studio-pc", os: "Linux", role: "server", addr: "[fe80::1%3]:24850", device: "s9", link: "direct" },
                       { name: "ubuntu-box", os: "Linux", role: "client", addr: "192.168.1.40:24850", device: "u2", link: "network" }],
          paired: [{ device: "d1", name: "desk-pc" }], needs_pairing: false, pairing_with: null, pair_error: null, transfers: [],
          layout: { screens: [] }, screen: { x: 0, y: 0, w: 1512, h: 982 } } : null,
        version: "0.3.0", update: { phase: "current", current: "0.3.0" } };
      if (cmd === "stop") running = false;
      if (cmd === "start") running = true;
      if (cmd === "save_config") Object.assign(cfg, args.config);
      return null;
    };
  }
  const status = () => running ? {
    running: true, role: cfg.role, name: cfg.name, os: "Windows",
    message: "Sharing with 2 computer(s)", error: null, active: "macbook",
    peers: [
      { name: "macbook", os: "MacOs", addr: "192.168.1.31", screen: { x: 0, y: 0, w: 1512, h: 982 }, rtt_ms: 2, link: "network" },
      { name: "ubuntu-box", os: "Linux", addr: "192.168.1.40", screen: { x: 0, y: 0, w: 2560, h: 1440 }, rtt_ms: 1, link: "direct" },
    ],
    diagnostics: { capture_alive: true, pinned: false, blocked_reason: null },
    discovered: [
      { name: "macbook", os: "MacOs", role: "client", addr: "192.168.1.31:24850", device: "b2", link: "network" },
      { name: "ubuntu-box", os: "Linux", role: "client", addr: "169.254.20.2:24850", link: "direct", device: "c3" },
    ],
    layout: cfg.layout, screen: { x: 0, y: 0, w: 2560, h: 1440 },
    wakeable: ["imac"],
    device: "a1", pairing_code: "485632", needs_pairing: false, pairing_with: null, pair_error: null, addresses: ["192.168.1.20"], port: 24850,
    paired: [{ device: "b2", name: "macbook" }, { device: "c3", name: "ubuntu-box" }],
    transfers: [
      { offer: 1, label: "holiday video.mp4", peer: "macbook", incoming: true, done: 912 * 1048576, total: 1450 * 1048576, finished: false, error: null },
      { offer: 2, label: "design.psd", peer: "ubuntu-box", incoming: true, done: 48 * 1048576, total: 48 * 1048576, finished: true, error: null },
    ],
  } : null;
  return async (cmd, args) => {
    switch (cmd) {
      case "snapshot": return { config: structuredClone(cfg), status: status(), os: "Windows", error: null, permission: null, wayland: false, wayland_ready: false,
        version: "2.2.0", update: { phase: "current", current: "2.2.0" } };
      case "save_profile": cfg.profiles[args.name] = args.layout || cfg.layout; return null;
      case "apply_profile": cfg.layout = cfg.profiles[args.name] || cfg.layout; return cfg.layout;
      case "delete_profile": delete cfg.profiles[args.name]; return null;
      case "save_config": Object.assign(cfg, args.config); return null;
      case "set_layout": cfg.layout = args.layout; return null;
      case "update_prefs": Object.assign(cfg, args.prefs); return null;
      case "start": running = true; return null;
      case "stop": running = false; return null;
      case "overview": return mockOverview();
      default: return null;
    }
  };
}

// AirDrop (Linux; Windows with a USB adapter).
const airdropRow = document.getElementById("airdropRow");
async function renderAirDrop() {
  if (!airdropRow) return;
  let s;
  try { s = await invoke("airdrop_state"); } catch (_) { return; }
  const always = document.getElementById("airdropAlwaysRow");
  if (!s || !s.possible) { airdropRow.hidden = true; always.hidden = true; return; }
  airdropRow.hidden = false;
  const sub = document.getElementById("airdropSub"), btn = document.getElementById("airdropBtn");
  btn.hidden = false;
  always.hidden = !s.installed;
  if (!s.installed) {
    if (s.windows) {
      sub.textContent = "Swap files with iPhones and Macs. Needs a MediaTek MT7612U USB Wi‑Fi adapter (about $20) and a one-time set-up that runs in its own window (20–40 minutes).";
      btn.textContent = "Set Up";
      btn.onclick = () => { btn.textContent = "Opening…"; invoke("airdrop_setup").catch((e) => { sub.textContent = String(e); }).finally(() => setTimeout(renderAirDrop, 3000)); };
    } else {
      sub.textContent = s.advice || "Swap files with iPhones and Macs.";
      btn.textContent = "Set Up";
      btn.onclick = () => { btn.textContent = "Opening…"; invoke("airdrop_setup").catch((e) => { sub.textContent = String(e); }).finally(() => setTimeout(renderAirDrop, 5000)); };
    }
    return;
  }
  // Set up: sending is in the menus and the island; receiving is the switch
  // below (or, where being visible takes the computer off Wi‑Fi, a while at a time).
  const st = s.status || {};
  always.hidden = s.costs_wifi;
  btn.hidden = !s.costs_wifi;
  if (s.costs_wifi) {
    btn.textContent = st.receiving ? "Stop" : "Let iPhones Send Here";
    btn.onclick = () => { btn.textContent = st.receiving ? "Stopping…" : "Turning on…"; invoke("airdrop_receive", { minutes: st.receiving ? 0 : 10 }).catch((e) => { sub.textContent = String(e); }).finally(() => setTimeout(renderAirDrop, 400)); };
    if (!st.receiving) { sub.textContent = "This Wi‑Fi card can't stay on Wi‑Fi while visible, so it's visible 10 minutes at a time. To send: drop files on the island and choose AirDrop."; return; }
  }
  sub.textContent = st.receiving
    ? `Visible as “${st.name || "this computer"}”. To send: drop files on the island and choose AirDrop, or right-click › Send with OpenHop › AirDrop.`
    : (s.missing && s.missing.length) ? "Not visible yet: " + s.missing[0]
    : st.reason ? st.reason : "To send: drop files on the island and choose AirDrop, or right-click › Send with OpenHop › AirDrop.";
}
renderAirDrop();
setInterval(() => { if (!document.hidden) renderAirDrop(); }, 30000);

// The shared folder.
const openShared = document.getElementById("openShared");
if (openShared) openShared.addEventListener("click", () => invoke("open_shared_folder").catch(() => {}));
