/* GEOG 464 memory.js: let your Leaflet map remember what a reader adds.
   (c) 2026 Luke Russell. All rights reserved. Students may copy and adapt it for GEOG 464.

   HOW TO USE
   1. Save this file as memory.js in the same folder as your index.html.
   2. In index.html, AFTER the script that makes your map, add:
        <script src="memory.js"></script>
        <script>addMemory(map);</script>
      (use your own map variable's name if it is not "map").
   3. Change only the part marked CHANGE THIS PART below.

   TWO ROUTES, SAME CREDIT
   - Personal (default): points are saved in the reader's own browser (localStorage).
     They survive a reload; nobody else sees them. Nothing to set up.
   - Shared: paste your own Firebase web config below, publish the rules from the kit,
     and every reader sees every point within a second.
*/

// ===== CHANGE THIS PART =====
const MEMORY = {
  // What a reader can add. Colour plus words, never colour alone.
  categories: {
    seen:    { label: "poor weather conditions",       colour: "#d95f02" },
    problem: { label: "road / transit route blocked",    colour: "#dad665" },
    idea:    { label: "safe route",    colour: "#5262de" },
    favorites: { label: "my places",    colour: "#1b9e77" 
     }
  },
  maxNote: 80,                       // characters
  // Where points may go: south, north, west, east. null means anywhere.
  bounds: null,                      // e.g. { south: 45.40, north: 45.60, west: -73.75, east: -73.45 }
  storageKey: null,                  // personal route: null gives each page folder its own notebook
  position: "topright",              // where the panel sits: topright, topleft, bottomright, bottomleft
  collection: "points",              // shared route: the Firestore collection name
  // Shared route only: paste your Firebase web config here. Leave apiKey as PASTE for the personal route.
  firebaseConfig: {
    apiKey: "PASTE",
    authDomain: "PASTE.firebaseapp.com",
    projectId: "PASTE",
    appId: "PASTE"
  }
};
// ===== END OF THE PART TO CHANGE =====

const MEMORY_SDK = "https://www.gstatic.com/firebasejs/12.18.0/";   // pinned version

const MEMORY_TEXT = {
  en: {
    addPoint: "Add a point",
    cancelAddingPoint: "Cancel placement",
    addingPoint: "Tap the map to place the point.",
    moreMapTools: "More map tools",
    clearMapClutter: "Clear temporary map items",
    loading: "Loading...",
    downloadPoints: "Download points (GeoJSON)",
    savedInBrowser: "Saved in this browser: ",
    shared: "Shared: ",
    point: "point",
    points: "points",
    noNote: "(no note)",
    deletePoint: "Delete my point",
    notSaved: "This browser would not save it (private mode?)",
    connecting: "Connecting...",
    databaseDenied: "The database said no",
    databaseUnavailable: "Could not reach the database",
    outsideArea: "That is outside this map's area",
    chooseKind: "Choose a kind of point",
    notConnected: "Not connected yet",
    rulesDenied: "The rules said no",
    notSavedPrefix: "Not saved: ",
    notDeletedPrefix: "Not deleted: ",
    whatKind: "What kind of point?",
    shortNote: "Short note, no names",
    save: "Save",
    category_seen: "poor weather conditions",
    category_problem: "road / transit route blocked",
    category_idea: "safe route",
    category_favorites: "my places"
  },
  fr: {
    addPoint: "Ajouter un point",
    cancelAddingPoint: "Annuler le placement",
    addingPoint: "Touchez la carte pour placer le point.",
    moreMapTools: "Plus d’outils cartographiques",
    clearMapClutter: "Effacer les éléments temporaires",
    loading: "Chargement...",
    downloadPoints: "Télécharger les points (GeoJSON)",
    savedInBrowser: "Enregistrés dans ce navigateur : ",
    shared: "Partagés : ",
    point: "point",
    points: "points",
    noNote: "(aucune note)",
    deletePoint: "Supprimer mon point",
    notSaved: "Ce navigateur n’a pas pu enregistrer (fenêtre privée ?)",
    connecting: "Connexion...",
    databaseDenied: "La base de données a refusé la demande",
    databaseUnavailable: "Impossible de joindre la base de données",
    outsideArea: "Ce point est à l’extérieur de la zone de cette carte",
    chooseKind: "Choisissez un type de point",
    notConnected: "Pas encore connecté",
    rulesDenied: "Les règles de la base de données ont refusé la demande",
    notSavedPrefix: "Non enregistré : ",
    notDeletedPrefix: "Non supprimé : ",
    whatKind: "Quel type de point ?",
    shortNote: "Courte note, sans nom",
    save: "Enregistrer",
    category_seen: "mauvaises conditions météorologiques",
    category_problem: "route ou ligne de transport bloquée",
    category_idea: "itinéraire sécuritaire",
    category_favorites: "mes lieux"
  }
};

function memoryText(key) {
  const language = document.documentElement.lang === "fr" ? "fr" : "en";
  return MEMORY_TEXT[language][key] || MEMORY_TEXT.en[key] || key;
}

function memoryCategoryLabel(category) {
  const language = document.documentElement.lang === "fr" ? "fr" : "en";
  return MEMORY_TEXT[language]["category_" + category] ||
    (MEMORY.categories[category] || { label: category }).label;
}

function addMemory(map) {
  const shared = !String(MEMORY.firebaseConfig.apiKey).startsWith("PASTE");
  // Your github.io projects share one browser storage area, so each page folder gets its own key.
  const storageKey = MEMORY.storageKey || ("geog464-memory:" + location.pathname.replace(/[^/]*$/, ""));
  const layer = L.layerGroup().addTo(map);
  let points = [];       // {id, lat, lng, cat, note, uid, ts}
  let adding = false;    // "Add a point" mode: the next click on the map adds a point
  let myUid = "me";
  let fb = null;         // Firebase functions, shared route only

  // ---------- a small panel on the map ----------
  const Panel = L.Control.extend({
    onAdd() {
      const box = L.DomUtil.create("div", "memory-panel");
      box.style.cssText = "background:#fff;padding:8px 10px;border-radius:8px;box-shadow:0 1px 4px rgba(0,0,0,.35);font:14px Arial,sans-serif;max-width:230px";
      box.innerHTML =
        '<button type="button" data-m="add" aria-pressed="false" style="width:100%;min-height:44px;font-weight:bold;cursor:pointer"></button>' +
        '<div data-m="add-hint" role="status" hidden></div>' +
        '<div data-m="status" role="status" style="margin:6px 0"></div>' +
        '<details data-m="more" class="memory-more">' +
        '<summary></summary>' +
        '<button type="button" data-m="clear" class="memory-clear-button"></button>' +
        '<ul data-m="legend" style="list-style:none;margin:6px 0;padding:0"></ul>' +
        '<button type="button" data-m="export"></button>' +
        '</details>';
      L.DomEvent.disableClickPropagation(box);
      return box;
    }
  });
  const panel = new Panel({ position: MEMORY.position || "topright" }).addTo(map).getContainer();
  const $ = (k) => panel.querySelector('[data-m="' + k + '"]');
  function renderLegend() {
    $("legend").textContent = "";
    for (const [key, category] of Object.entries(MEMORY.categories)) {
      const li = document.createElement("li");
      const sw = document.createElement("span");
      sw.style.cssText = "display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:6px;background:" + category.colour;
      li.append(sw, document.createTextNode(memoryCategoryLabel(key)));
      $("legend").append(li);
    }
  }
  function status(text) { $("status").textContent = text; }

  function draw() {
    layer.clearLayers();
    for (const p of points) {
      const c = MEMORY.categories[p.cat] || { colour: "#666" };
      L.circleMarker([p.lat, p.lng], { radius: 9, color: "#fff", weight: 2, fillColor: c.colour, fillOpacity: 0.9 })
        .bindPopup(() => popup(p)).addTo(layer);
    }
    status((shared ? memoryText("shared") : memoryText("savedInBrowser")) +
      points.length + " " + memoryText(points.length === 1 ? "point" : "points"));
  }

  // A reader's note is typed by a stranger: show it with textContent, never innerHTML.
  function popup(p) {
    const box = document.createElement("div");
    const h = document.createElement("strong");
    h.textContent = memoryCategoryLabel(p.cat);
    const n = document.createElement("div");
    n.textContent = p.note || memoryText("noNote");
    box.append(h, n);
    if (!shared || p.uid === myUid) {
      const del = document.createElement("button");
      del.type = "button"; del.textContent = memoryText("deletePoint"); del.style.marginTop = "6px";
      del.addEventListener("click", () => remove(p.id));
      box.append(del);
    }
    return box;
  }

  // ---------- personal route: localStorage ----------
  function loadLocal() {
    try { points = JSON.parse(localStorage.getItem(storageKey) || "[]"); }
    catch (e) { points = []; }
    draw();
  }
  function saveLocal() {
    try { localStorage.setItem(storageKey, JSON.stringify(points)); return true; }
    catch (e) { status(memoryText("notSaved")); return false; }
  }

  // ---------- shared route: Firebase ----------
  async function startShared() {
    status(memoryText("connecting"));
    try {
      const app = await import(MEMORY_SDK + "firebase-app.js");
      const fs = await import(MEMORY_SDK + "firebase-firestore.js");
      const au = await import(MEMORY_SDK + "firebase-auth.js");
      const fapp = app.initializeApp(MEMORY.firebaseConfig);
      const db = fs.getFirestore(fapp);
      const auth = au.getAuth(fapp);
      await au.signInAnonymously(auth);            // a random, anonymous id for this browser
      myUid = auth.currentUser.uid;
      fb = { fs, db };
      const q = fs.query(fs.collection(db, MEMORY.collection), fs.orderBy("ts", "desc"), fs.limit(500));
      fs.onSnapshot(q, (snap) => {
        points = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        draw();
      }, (err) => status(memoryText("databaseDenied") + ": " + (err.code || err.message)));
    } catch (err) {
      console.error(err);
      status(memoryText("databaseUnavailable") + ": " + (err.code || err.message));
    }
  }

  // ---------- adding and removing ----------
  function inside(lat, lng) {
    const b = MEMORY.bounds;
    return !b || (lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east);
  }

  async function add(lat, lng, cat, note) {
    note = (note || "").trim().slice(0, MEMORY.maxNote);
    lat = Math.round(lat * 1e5) / 1e5; lng = Math.round(lng * 1e5) / 1e5;   // about 1 m
    if (!inside(lat, lng)) { status(memoryText("outsideArea")); return; }
    if (!MEMORY.categories[cat]) { status(memoryText("chooseKind")); return; }
    if (shared) {
      if (!fb) { status(memoryText("notConnected")); return; }
      try {
        await fb.fs.addDoc(fb.fs.collection(fb.db, MEMORY.collection),
          { lat, lng, cat, note, uid: myUid, ts: fb.fs.serverTimestamp() });
      } catch (err) {
        status(err.code === "permission-denied"
          ? memoryText("rulesDenied")
          : memoryText("notSavedPrefix") + (err.code || err.message));
      }
    } else {
      points.unshift({ id: "p" + Date.now(), lat, lng, cat, note, uid: "me", ts: Date.now() });
      if (saveLocal()) draw(); else points.shift();   // not saved: do not pretend it was
    }
  }

  async function remove(id) {
    map.closePopup();
    if (shared) {
      try { await fb.fs.deleteDoc(fb.fs.doc(fb.db, MEMORY.collection, id)); }
      catch (err) { status(memoryText("notDeletedPrefix") + (err.code || err.message)); }
    } else {
      const before = points;
      points = points.filter((p) => p.id !== id);
      if (saveLocal()) draw(); else points = before;   // not deleted: keep showing it
    }
  }

  // "Add a point" switches on adding for ONE click. While it is on, memory.js catches that click
  // before Leaflet sees it, so your map's own click actions (nearest place, popups) do not also fire.
  function setAdding(on) {
    adding = on;
    $("add").textContent = on ? memoryText("cancelAddingPoint") : memoryText("addPoint");
    $("add").setAttribute("aria-pressed", String(on));
    $("add-hint").textContent = on ? memoryText("addingPoint") : "";
    $("add-hint").hidden = !on;
    map.getContainer().style.cursor = on ? "crosshair" : "";
  }
  $("add").addEventListener("click", () => setAdding(!adding));
  $("clear").addEventListener("click", () => {
    setAdding(false);
    map.fire("clearMapClutter");
  });

  map.getContainer().addEventListener("click", (ev) => {
    if (!adding) return;
    if (ev.target.closest(".leaflet-control, .leaflet-popup")) return;   // clicks on panels and popups pass through
    ev.stopPropagation();                    // your other map click handlers do not run for this click
    setAdding(false);
    openForm(map.mouseEventToLatLng(ev));
  }, true);                                  // true = catch it on the way in, before Leaflet

  function openForm(latlng) {
    const form = document.createElement("form");
    const sel = document.createElement("select");
    sel.setAttribute("aria-label", memoryText("whatKind"));
    for (const [k, c] of Object.entries(MEMORY.categories)) {
      const o = document.createElement("option"); o.value = k; o.textContent = memoryCategoryLabel(k); sel.append(o);
    }
    const inp = document.createElement("input");
    inp.maxLength = MEMORY.maxNote; inp.placeholder = memoryText("shortNote"); inp.setAttribute("aria-label", memoryText("shortNote"));
    inp.style.cssText = "display:block;margin:6px 0;width:100%";
    const ok = document.createElement("button"); ok.type = "submit"; ok.textContent = memoryText("save");
    form.append(sel, inp, ok);
    form.addEventListener("submit", (ev) => { ev.preventDefault(); map.closePopup(); add(latlng.lat, latlng.lng, sel.value, inp.value); });
    L.popup().setLatLng(latlng).setContent(form).openOn(map);
    setTimeout(() => sel.focus(), 50);
  }

  // ---------- download what is on the map ----------
  $("export").addEventListener("click", () => {
    const gj = { type: "FeatureCollection", features: points.map((p) => ({
      type: "Feature", geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      properties: { category: memoryCategoryLabel(p.cat), note: p.note } })) };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(gj, null, 2)], { type: "application/geo+json" }));
    a.download = "points.geojson"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  function applyLanguage() {
    $("export").textContent = memoryText("downloadPoints");
    $("clear").textContent = memoryText("clearMapClutter");
    $("more").querySelector("summary").textContent = memoryText("moreMapTools");
    renderLegend();
    setAdding(adding);
    draw();
  }

  document.addEventListener("maplanguagechange", applyLanguage);
  applyLanguage();
  if (shared) startShared(); else loadLocal();
  return { get points() { return points; }, get shared() { return shared; } };   // handy for testing
}