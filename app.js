/* =============================================================================
   Estate CRM — app.js
   A Google-Drive-backed CRM for real-estate brokers.
   Broker mode: full CRUD on clients + properties + assignments.
   Client mode: read-only view of own record + assigned properties.
   Data is stored as JSON files inside a single Drive folder.
   ============================================================================= */

(() => {
"use strict";

const CFG = window.APP_CONFIG;
const STATUSES = [
  { id: "new", label: "New Lead" },
  { id: "contacted", label: "Contacted" },
  { id: "visit", label: "Site Visit" },
  { id: "negotiation", label: "Negotiation" },
  { id: "closed", label: "Closed (Won)" },
  { id: "lost", label: "Lost" }
];

/* ----------------------- Tiny helpers ----------------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) n.setAttribute(k, v);
  });
  kids.flat().forEach(k => { if (k == null) return; n.append(k.nodeType ? k : document.createTextNode(String(k))); });
  return n;
};
const toast = (msg, type = "") => {
  const t = $("#toast"); t.textContent = msg; t.className = `toast show ${type}`;
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), 2800);
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
var ENT = {};
ENT[38] = String.fromCharCode(38, 97, 109, 112, 59);  // &
ENT[60] = String.fromCharCode(38, 108, 116, 59);  // <
ENT[62] = String.fromCharCode(38, 103, 116, 59);  // >
ENT[34] = String.fromCharCode(38, 113, 117, 111, 116, 59);  // "
ENT[39] = String.fromCharCode(38, 35, 51, 57, 59);  // '
const escapeHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
    return ENT[ch.charCodeAt(0)] || ch;
  });

async function driveFetch(path, opts = {}) {
  const headers = { Authorization: "Bearer " + State.token, ...opts.headers };
  if (opts.body && !(opts.body instanceof FormData)) headers["Content-Type"] = "application/json";
  const r = await fetch("https://www.googleapis.com" + path, { ...opts, headers });
  if (r.status === 204) return null;
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try { const j = await r.json(); msg = j.error?.message || msg; } catch {}
    throw new Error(msg);
  }
  const ct = r.headers.get("content-type") || "";
  return ct.includes("application/json") ? r.json() : r.text();
}

async function ensureDrive() {
  // Find or create the app folder
  const q = `name='${CFG.DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  let folder = await driveFetch(`/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`);
  if (folder.files && folder.files.length) {
    State.folderId = folder.files[0].id;
  } else {
    const created = await driveFetch("/drive/v3/files", {
      method: "POST", body: JSON.stringify({ name: CFG.DRIVE_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" })
    });
    State.folderId = created.id;
  }

  // Ensure each data file exists
  for (const [key, fname] of Object.entries(CFG.FILES)) {
    const fq = `name='${fname}' and '${State.folderId}' in parents and trashed=false`;
    let found = await driveFetch(`/drive/v3/files?q=${encodeURIComponent(fq)}&fields=files(id,name)&pageSize=1`);
    if (found.files && found.files.length) {
      State.fileIds[key] = found.files[0].id;
    } else {
      // create empty file
      const meta = { name: fname, parents: [State.folderId], mimeType: "application/json" };
      const boundary = "rcrm" + uid();
      const body =
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
        `--${boundary}\r\nContent-Type: application/json\r\n\r\n[]\r\n--${boundary}--`;
      const created = await driveFetch("/upload/drive/v3/files?uploadType=multipart&fields=id", {
        method: "POST",
        headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
        body
      });
      State.fileIds[key] = created.id;
    }
  }

  // Load data
  await reloadAll();
}

async function readFile(fileKey) {
  const id = State.fileIds[fileKey];
  if (!id) return [];
  const txt = await driveFetch(`/drive/v3/files/${id}?alt=media`, { headers: {} });
  try { return JSON.parse(txt); } catch { return []; }
}

async function writeFile(fileKey, data) {
  const id = State.fileIds[fileKey];
  if (!id) throw new Error("No file id for " + fileKey);
  const boundary = "rcrm" + uid();
  const body =
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n--${boundary}--`;
  await driveFetch(`/upload/drive/v3/files/${id}?uploadType=multipart&fields=id`, {
    method: "PATCH",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body
  });
}

async function reloadAll() {
  const [c, p, a] = await Promise.all([
    readFile("CLIENTS"), readFile("PROPERTIES"), readFile("ASSIGNMENTS")
  ]);
  State.clients = Array.isArray(c) ? c : [];
  State.properties = Array.isArray(p) ? p : [];
  State.assignments = (a && typeof a === "object" && !Array.isArray(a)) ? a : {};
}

/* Persist helpers */
const saveClients = () => writeFile("CLIENTS", State.clients);
const saveProperties = () => writeFile("PROPERTIES", State.properties);
const saveAssignments = () => writeFile("ASSIGNMENTS", State.assignments);

/* ============================================================
   NAV + VIEWS
   ============================================================ */
function renderNav() {
  const nav = $("#nav"); nav.innerHTML = "";
  const acct = $("#account"); acct.innerHTML = "";

  const items = State.isBroker
    ? [["dashboard", "Dashboard"], ["clients", "Clients"], ["properties", "Properties"], ["assignments", "Assign"]]
    : [["client", "My Info"]];

  items.forEach(([id, label]) => {
    const b = el("button", { onclick: () => showView(id) }, label);
    b.dataset.view = id;
    nav.append(b);
  });

  acct.append(
    el("span", { class: "email" }, State.user?.email || ""),
    el("span", { class: "role" }, State.isBroker ? "Broker" : "Client"),
    el("button", { class: "btn ghost", onclick: signOut }, "Sign out")
  );
}

function showView(name) {
  State.currentView = name;
  $$(".view").forEach(v => v.classList.remove("active"));
  const v = $("#view-" + name); if (v) v.classList.add("active");
  $$("#nav button").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  if (name === "dashboard") renderDashboard();
  if (name === "clients") renderClients();
  if (name === "properties") renderProperties();
  if (name === "assignments") renderAssignments();
  if (name === "client") renderClientView();
}

function signOut() {
  State.token = null; State.user = null; State.isBroker = false;
  State.clients = []; State.properties = []; State.assignments = {};
  $("#nav").innerHTML = ""; $("#account").innerHTML = "";
  showView("splash");
}

/* ============================================================
   BROKER: DASHBOARD
   ============================================================ */
function renderDashboard() {
  const counts = {};
  STATUSES.forEach(s => counts[s.id] = 0);
  State.clients.forEach(c => { counts[c.status] = (counts[c.status] || 0) + 1; });

  const cards = [
    { label: "Total Clients", value: State.clients.length, sub: "All time", cls: "" },
    { label: "Total Properties", value: State.properties.length, sub: "In catalogue", cls: "" },
    { label: "Active Leads", value: (counts.new + counts.contacted + counts.visit + counts.negotiation), sub: "In progress", cls: "" },
    { label: "Closed (Won)", value: counts.closed, sub: "Successful deals", cls: "" },
  ];
  $("#dash-cards").innerHTML = "";
  cards.forEach(c => $("#dash-cards").append(
    el("div", { class: "card" },
      el("div", { class: "label" }, c.label),
      el("div", { class: "value" }, String(c.value)),
      el("div", { class: "sub" }, c.sub)
    )
  ));
}

/* ============================================================
   BROKER: CLIENTS
   ============================================================ */
function statusLabel(id) { return STATUSES.find(s => s.id === id)?.label || id; }

function renderClients() {
  const tbody = $("#clients-table tbody"); tbody.innerHTML = "";
  const q = ($("#client-search")?.value || "").toLowerCase();

  const filtered = State.clients.filter(c =>
    !q || [c.name, c.phone, c.email, c.requirement, statusLabel(c.status)].join(" ").toLowerCase().includes(q)
  );

  if (!filtered.length) {
    tbody.append(el("tr", {}, el("td", { colspan: 7, class: "empty" }, "No clients yet. Click “+ Add client”.")));
    return;
  }

  filtered.forEach(c => {
    tbody.append(el("tr", {},
      el("td", {}, c.name || "—"),
      el("td", {}, c.phone || "—"),
      el("td", {}, c.budget ? "₹" + Number(c.budget).toLocaleString("en-IN") : "—"),
      el("td", {}, escapeHtml(c.requirement || "—")),
      el("td", {}, el("span", { class: `status status-${c.status}` }, statusLabel(c.status))),
      el("td", {}, c.email || el("span", { class: "muted" }, "not set")),
      el("td", {}, el("div", { class: "row-actions" },
        el("button", { class: "btn", onclick: () => editClient(c.id) }, "Edit"),
        el("button", { class: "btn danger", onclick: () => deleteClient(c.id) }, "Delete")
      ))
    ));
  });
}

function openClientForm(client = null) {
  const isEdit = !!client;
  const body = $("#modal-body"); body.innerHTML = "";
  const c = client || { name: "", phone: "", email: "", budget: "", requirement: "", status: "new", notes: "" };

  body.append(
    field("name", "Full name *", "text", c.name, "required"),
    field("phone", "Phone", "tel", c.phone),
    field("email", "Email (client's Google email — used so they can sign in & see their record)", "email", c.email),
    field("budget", "Budget (₹)", "number", c.budget),
    formGroup("requirement", "Requirement", el("textarea", { id: "f-requirement" }, c.requirement || "")),
    formGroup("status", "Status", (() => {
      const s = el("select", { id: "f-status" });
      STATUSES.forEach(st => { const o = el("option", { value: st.id }, st.label); if (st.id === c.status) o.selected = true; s.append(o); });
      return s;
    })()),
    formGroup("notes", "Notes", el("textarea", { id: "f-notes" }, c.notes || ""))
  );

  $("#modal-title").textContent = isEdit ? "Edit client" : "Add client";
  $("#modal-body").append(
    el("div", { class: "form-actions" },
      el("button", { class: "btn", onclick: closeModal }, "Cancel"),
      el("button", { class: "btn primary", onclick: () => saveClient(isEdit ? client.id : null) }, isEdit ? "Save changes" : "Add client")
    )
  );
  openModal();
}

function field(name, label, type, value, extra = "") {
  return formGroup(name, label, el("input", { id: `f-${name}`, type, value: value ?? "", ...(extra === "required" ? { required: "true" } : {}) }));
}
function formGroup(name, label, input) {
  return el("div", { class: "form-group" }, el("label", { for: `f-${name}` }, label), input);
}

async function saveClient(id) {
  const data = {
    name: $("#f-name").value.trim(),
    phone: $("#f-phone").value.trim(),
    email: $("#f-email").value.trim().toLowerCase(),
    budget: $("#f-budget").value ? Number($("#f-budget").value) : "",
    requirement: $("#f-requirement").value.trim(),
    status: $("#f-status").value,
    notes: $("#f-notes").value.trim()
  };
  if (!data.name) { toast("Name is required", "error"); return; }

  try {
    if (id) {
      const idx = State.clients.findIndex(c => c.id === id);
      State.clients[idx] = { ...State.clients[idx], ...data };
    } else {
      State.clients.push({ id: uid(), createdAt: new Date().toISOString(), ...data });
    }
    await saveClients();
    closeModal();
    renderClients();
    toast("Client saved", "success");
  } catch (e) { toast("Save failed: " + e.message, "error"); }
}

async function deleteClient(id) {
  const c = State.clients.find(x => x.id === id);
  if (!confirm(`Delete client "${c?.name}"? This cannot be undone.`)) return;
  State.clients = State.clients.filter(x => x.id !== id);
  delete State.assignments[id];
  try { await Promise.all([saveClients(), saveAssignments()]); }
  catch (e) { toast("Delete failed: " + e.message, "error"); return; }
  renderClients();
  toast("Client deleted", "success");
}

function editClient(id) { openClientForm(State.clients.find(c => c.id === id)); }

/* ============================================================
   BROKER: PROPERTIES
   ============================================================ */
function renderProperties() {
  const grid = $("#props-grid"); grid.innerHTML = "";
  const q = ($("#prop-search")?.value || "").toLowerCase();
  const filtered = State.properties.filter(p =>
    !q || [p.title, p.location, p.type, String(p.price)].join(" ").toLowerCase().includes(q)
  );
  if (!filtered.length) { grid.append(el("div", { class: "empty" }, "No properties yet. Click “+ Add property”.")); return; }

  filtered.forEach(p => {
    grid.append(el("div", { class: "prop-card" },
      el("div", { class: "prop-title" }, escapeHtml(p.title || "Untitled")),
      el("div", { class: "prop-price" }, p.price ? "₹" + Number(p.price).toLocaleString("en-IN") : "—"),
      el("div", { class: "prop-meta" },
        el("span", {}, "📍 " + escapeHtml(p.location || "—")),
        el("span", {}, "🏠 " + escapeHtml(p.type || "—")),
        el("span", {}, "🛏 " + escapeHtml(String(p.bedrooms || "—")) + " BHK")
      ),
      p.notes ? el("div", { class: "muted" }, escapeHtml(p.notes)) : null,
      el("div", { class: "prop-actions" },
        el("button", { class: "btn", onclick: () => editProperty(p.id) }, "Edit"),
        el("button", { class: "btn danger", onclick: () => deleteProperty(p.id) }, "Delete")
      )
    ));
  });
}

function openPropertyForm(prop = null) {
  const isEdit = !!prop;
  const p = prop || { title: "", price: "", location: "", type: "", bedrooms: "", notes: "" };
  const body = $("#modal-body"); body.innerHTML = "";
  body.append(
    field("title", "Title *", "text", p.title, "required"),
    field("price", "Price (₹)", "number", p.price),
    field("location", "Location", "text", p.location),
    field("type", "Type (e.g. Apartment, Villa, Plot)", "text", p.type),
    field("bedrooms", "Bedrooms (BHK)", "number", p.bedrooms),
    formGroup("notes", "Notes", el("textarea", { id: "f-notes" }, p.notes || ""))
  );
  $("#modal-title").textContent = isEdit ? "Edit property" : "Add property";
  body.append(el("div", { class: "form-actions" },
    el("button", { class: "btn", onclick: closeModal }, "Cancel"),
    el("button", { class: "btn primary", onclick: () => saveProperty(isEdit ? prop.id : null) }, isEdit ? "Save changes" : "Add property")
  ));
  openModal();
}

async function saveProperty(id) {
  const data = {
    title: $("#f-title").value.trim(),
    price: $("#f-price").value ? Number($("#f-price").value) : "",
    location: $("#f-location").value.trim(),
    type: $("#f-type").value.trim(),
    bedrooms: $("#f-bedrooms").value ? Number($("#f-bedrooms").value) : "",
    notes: $("#f-notes").value.trim()
  };
  if (!data.title) { toast("Title is required", "error"); return; }
  try {
    if (id) {
      const idx = State.properties.findIndex(p => p.id === id);
      State.properties[idx] = { ...State.properties[idx], ...data };
    } else {
      State.properties.push({ id: uid(), createdAt: new Date().toISOString(), ...data });
    }
    await saveProperties();
    closeModal();
    renderProperties();
    toast("Property saved", "success");
  } catch (e) { toast("Save failed: " + e.message, "error"); }
}

async function deleteProperty(id) {
  if (!confirm("Delete this property?")) return;
  State.properties = State.properties.filter(p => p.id !== id);
  // remove from assignments
  Object.keys(State.assignments).forEach(cid => {
    State.assignments[cid] = (State.assignments[cid] || []).filter(pid => pid !== id);
  });
  try { await Promise.all([saveProperties(), saveAssignments()]); }
  catch (e) { toast("Delete failed: " + e.message, "error"); return; }
  renderProperties();
  toast("Property deleted", "success");
}
function editProperty(id) { openPropertyForm(State.properties.find(p => p.id === id)); }

/* ============================================================
   BROKER: ASSIGNMENTS
   ============================================================ */
function renderAssignments() {
  const sel = $("#assign-client");
  sel.innerHTML = "";
  if (!State.clients.length) { sel.append(el("option", {}, "Add clients first")); $("#assign-results").innerHTML = ""; return; }
  State.clients.forEach(c => sel.append(el("option", { value: c.id }, `${c.name} — ${c.email || "no email"}`)));
  sel.onchange = renderAssignmentList;
  renderAssignmentList();
}

function renderAssignmentList() {
  const cid = $("#assign-client").value;
  const box = $("#assign-results"); box.innerHTML = "";
  if (!cid) return;
  const assigned = new Set(State.assignments[cid] || []);

  const header = el("div", {},
    el("strong", {}, "Tap to assign / unassign properties"),
    el("div", { class: "muted" }, `${assigned.size} assigned to this client`)
  );
  box.append(header);

  if (!State.properties.length) { box.append(el("div", { class: "empty" }, "No properties yet.")); return; }

  State.properties.forEach(p => {
    const isOn = assigned.has(p.id);
    box.append(el("div", { class: "assign-prop" },
      el("div", { class: "assign-info" },
        el("span", {}, escapeHtml(p.title)),
        el("small", {}, `${p.location || "—"} · ${p.price ? "₹" + Number(p.price).toLocaleString("en-IN") : "—"}`)
      ),
      el("button", {
        class: `btn ${isOn ? "primary" : ""}`,
        onclick: async () => {
          const list = State.assignments[cid] || [];
          State.assignments[cid] = isOn ? list.filter(x => x !== p.id) : [...list, p.id];
          try { await saveAssignments(); renderAssignmentList(); }
          catch (e) { toast("Update failed: " + e.message, "error"); }
        }
      }, isOn ? "✓ Assigned" : "Assign")
    ));
  });
}

/* ============================================================
   CLIENT MODE
   ============================================================ */
function renderClientView() {
  const me = State.user?.email?.toLowerCase();
  const myRecord = State.clients.find(c => (c.email || "").toLowerCase() === me);

  const card = $("#client-card"); card.innerHTML = "";
  if (!myRecord) {
    card.append(el("div", { class: "empty" },
      "Your broker hasn't created a client record for " + escapeHtml(State.user?.email || "your email") + " yet. ",
      "Please ask them to add your Google email to your client profile."
    ));
    $("#client-props-grid").innerHTML = "";
    return;
  }

  const rows = [
    ["Name", myRecord.name],
    ["Phone", myRecord.phone],
    ["Email", myRecord.email],
    ["Budget", myRecord.budget ? "₹" + Number(myRecord.budget).toLocaleString("en-IN") : "—"],
    ["Requirement", myRecord.requirement],
    ["Status", ""],
    ["Notes from broker", myRecord.notes]
  ];
  rows.forEach(([label, val]) => {
    let valNode = val || "—";
    if (label === "Status") valNode = el("span", { class: `status status-${myRecord.status}` }, statusLabel(myRecord.status));
    card.append(
      el("div", { class: "field-label" }, label),
      el("div", { class: "field-value" }, valNode)
    );
  });

  // Assigned properties
  const grid = $("#client-props-grid"); grid.innerHTML = "";
  const myProps = (State.assignments[myRecord.id] || [])
    .map(pid => State.properties.find(p => p.id === pid))
    .filter(Boolean);

  if (!myProps.length) { grid.append(el("div", { class: "empty" }, "No properties shared with you yet.")); return; }

  myProps.forEach(p => {
    grid.append(el("div", { class: "prop-card" },
      el("div", { class: "prop-title" }, escapeHtml(p.title || "Untitled")),
      el("div", { class: "prop-price" }, p.price ? "₹" + Number(p.price).toLocaleString("en-IN") : "—"),
      el("div", { class: "prop-meta" },
        el("span", {}, "📍 " + escapeHtml(p.location || "—")),
        el("span", {}, "🏠 " + escapeHtml(p.type || "—")),
        el("span", {}, "🛏 " + escapeHtml(String(p.bedrooms || "—")) + " BHK")
      ),
      p.notes ? el("div", { class: "muted" }, escapeHtml(p.notes)) : null
    ));
  });
}

/* ============================================================
   MODAL
   ============================================================ */
function openModal() { $("#modal-overlay").classList.add("show"); }
function closeModal() { $("#modal-overlay").classList.remove("show"); }

/* ============================================================
   WIRE UP
   ============================================================ */
function bindEvents() {
  $("#btn-signin").addEventListener("click", () => initGoogleButton());
  $("#modal-close").addEventListener("click", closeModal);
  $("#modal-overlay").addEventListener("click", (e) => { if (e.target.id === "modal-overlay") closeModal(); });
  $("#btn-add-client")?.addEventListener("click", () => openClientForm());
  $("#btn-add-prop")?.addEventListener("click", () => openPropertyForm());
  $("#client-search")?.addEventListener("input", renderClients);
  $("#prop-search")?.addEventListener("input", renderProperties);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });
}

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  if (CFG.CLIENT_ID === "YOUR_CLIENT_ID.apps.googleusercontent.com") {
    $("#btn-signin").textContent = "⚠ Set CLIENT_ID in config.js first";
    $("#btn-signin").disabled = true;
  }
});

})();
