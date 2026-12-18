const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];

let data;
let activeRegion = "All";
let activeView = "overview";
let selectedGapCity = "All";
let selectedMapCity = null;
let activeStory = "heart";
let activeSymptom = "chest pain";
let activeInfra = "osm";
let specialtyMedianFee = new Map();
let toastTimer;
let shownDoctorCount = 12;

// Compact fallback for city_public_facilities.csv: [osm_facilities, osm_hospitals, bos_govt_hospitals, bos_govt_beds, is_exact_district]
const PUBLIC_FAC_FALLBACK = {
  "karachi":[1877,893,null,null,1],"lahore":[372,239,49,16064,1],"islamabad":[119,82,null,null,1],
  "rawalpindi":[149,107,16,3341,1],"faisalabad":[141,104,19,4285,1],"multan":[63,53,18,3063,1],
  "peshawar":[100,64,null,null,1],"hyderabad":[74,62,null,null,1],"quetta":[29,22,null,null,1],
  "gujranwala":[49,39,11,952,1],"bahawalpur":[36,22,12,2333,1],"sargodha":[14,8,16,1287,1],
  "sialkot":[36,28,9,841,1],"gujrat":[71,54,14,535,1],"sahiwal":[10,5,7,955,1],
  "mardan":[20,12,null,null,1],"abbottabad":[16,12,null,null,1],"rahim-yar-khan":[15,11,6,1193,1],
  "jhelum":[19,16,6,420,1],"okara":[9,7,6,549,1],"kasur":[12,5,7,478,1],
  "dera-ghazi-khan":[12,10,7,1133,1],"toba-tek-singh":[9,7,7,652,1],"chakwal":[11,6,6,390,1],
  "wah-cantt":[149,107,16,3341,0],"nowshera":[8,7,null,null,1],"muzaffargarh":[12,11,6,653,1],
  "jhang":[4,3,8,606,1],"haripur":[13,12,null,null,1],"khanewal":[16,6,6,473,1],
  "mandi-bahauddin":[20,14,7,429,1],"hafizabad":[6,6,3,197,1],"swabi":[7,6,null,null,1],
  "bahawalnagar":[8,7,6,643,1],"ferozewala":[32,25,10,1142,0],"gojra":[9,7,7,652,0],
  "mansehra":[8,6,null,null,1],"ali-pur":[12,11,6,653,0]
};

function getPublicFacility(citySlug) {
  const row = (data?.public_facilities || []).find(r => r.city === citySlug);
  if (row) {
    return {
      osmFacilities: Number(row.osm_facilities || 0),
      osmHospitals: Number(row.osm_hospitals || 0),
      govtHospitals: row.bos_govt_hospitals !== "" ? Number(row.bos_govt_hospitals) : null,
      govtBeds: row.bos_govt_beds !== "" ? Number(row.bos_govt_beds) : null,
      isExact: Number(row.is_exact_district || 0) === 1
    };
  }
  const fb = PUBLIC_FAC_FALLBACK[citySlug];
  if (!fb) return { osmFacilities: 0, osmHospitals: 0, govtHospitals: null, govtBeds: null, isExact: false };
  return { osmFacilities: fb[0], osmHospitals: fb[1], govtHospitals: fb[2], govtBeds: fb[3], isExact: fb[4] === 1 };
}

function buildSpecialtyMedians() {
  const buckets = new Map();
  for (const d of (data?.doctors || [])) {
    const fee = Number(d.fee_mid_pkr);
    if (!fee || fee <= 0) continue;
    if (!buckets.has(d.specialty)) buckets.set(d.specialty, []);
    buckets.get(d.specialty).push(fee);
  }
  specialtyMedianFee = new Map();
  for (const [spec, arr] of buckets.entries()) {
    arr.sort((a, b) => a - b);
    specialtyMedianFee.set(spec, Math.round(arr[Math.floor(arr.length / 2)]));
  }
}

const fmt = n => Number(n || 0).toLocaleString("en-US");
const number = (r, k) => Number(r?.[k] || 0);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const norm = s => String(s || "").trim().toLowerCase();
const isHub = r => String(r.city_tier || "").toLowerCase().includes("tier 1");
const regionCities = () => (data?.cities || []).filter(c => activeRegion === "All" || c.province === activeRegion);
const motionOn = () => document.documentElement.classList.contains("motion-on") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
let mapPoppedOnce = false;

function animateNumber(el, target, formatFn, duration = 680) {
  if (!el) return;
  if (!motionOn() || !isFinite(target)) { el.textContent = formatFn(target); return; }
  const start = performance.now();
  const from = 0;
  if (el._raf) cancelAnimationFrame(el._raf);
  const tick = now => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = formatFn(from + (target - from) * eased);
    if (t < 1) el._raf = requestAnimationFrame(tick);
    else el.textContent = formatFn(target);
  };
  el._raf = requestAnimationFrame(tick);
}

function paintHeroWaffle(hubPct) {
  const host = $("#heroWaffle");
  if (!host) return;
  const hubDots = Math.max(0, Math.min(100, Math.round(hubPct)));
  let html = "";
  for (let i = 0; i < 100; i++) {
    const row = Math.floor(i / 20);
    const col = i % 20;
    const delay = (col * 16) + (row * 42);
    const cls = i < hubDots ? "hub" : "reg";
    html += `<span class="waffle-dot ${cls} pop" style="--d:${delay}ms"></span>`;
  }
  host.innerHTML = html;
}

function initScrollReveal() {
  const targets = $$(".kpi-card, .panel, .story-tabs, .spotlight-card, .case-card");
  if (!("IntersectionObserver" in window) || !motionOn()) return;
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting) {
        e.target.classList.add("in-view");
        io.unobserve(e.target);
      }
    }
  }, { threshold: 0.08, rootMargin: "0px 0px -24px 0px" });
  targets.forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight * 0.92) {
      el.classList.add("in-view");
    } else {
      el.classList.add("reveal-target");
      io.observe(el);
    }
  });
}

const STORIES = {
  heart: {
    title: "Heart and breathing symptoms",
    sub: "Across 1,248 medical conditions, chest pain and breathing trouble appear together far more often than by chance.",
    specialty: "cardiologist",
    specialtyLabel: "Cardiologist",
    defaultSymptom: "chest pain",
    pills: ["chest pain", "shortness of breath", "cough", "dizziness"],
    examples: ["Asthma", "Acute respiratory distress syndrome", "Chronic obstructive pulmonary disease", "Heart failure"],
    pairs: [
      { label: "Chest pain + Shortness of breath", lift: 5.5, note: "5.5× more likely together (70% of chest pain entries also list shortness of breath)" },
      { label: "Sneezing + Cough", lift: 6.7, note: "6.7× more likely together (89% of sneezing entries also list cough)" },
      { label: "Shortness of breath + Fatigue", lift: 2.3, note: "2.3× more likely together across cardiopulmonary conditions" }
    ]
  },
  mental: {
    title: "Mental health symptoms",
    sub: "Anxiety and depression form the single strongest symptom link in the entire 1,248-condition dataset.",
    specialty: "psychologist",
    specialtyLabel: "Psychologist",
    defaultSymptom: "anxiety",
    pills: ["anxiety", "depression", "fatigue", "headache"],
    examples: ["Generalized anxiety disorder", "Major depressive disorder", "Panic disorder", "Post-traumatic stress disorder"],
    pairs: [
      { label: "Anxiety + Depression", lift: 8.4, note: "8.4× more likely together (strongest pair in the entire dataset)" },
      { label: "Depression + Fatigue", lift: 2.4, note: "Commonly co-listed in mood and chronic fatigue conditions" },
      { label: "Anxiety + Dizziness", lift: 2.1, note: "Frequently appear together in stress and panic conditions" }
    ]
  },
  stomach: {
    title: "Stomach and digestive symptoms",
    sub: "Digestive symptoms cluster tightly around four core complaints: nausea, vomiting, diarrhea, and abdominal pain.",
    specialty: "gastroenterologist",
    specialtyLabel: "Gastroenterologist",
    defaultSymptom: "nausea",
    pills: ["nausea", "vomiting", "diarrhea", "abdominal pain"],
    examples: ["Acute cholecystitis", "Gastroenteritis", "Amebiasis", "Peptic ulcer disease"],
    pairs: [
      { label: "Diarrhea + Nausea + Abdominal pain + Vomiting", lift: 6.7, note: "6.7× more likely together across enteric and GI conditions" },
      { label: "Abdominal pain + Nausea + Diarrhea + Fever", lift: 6.2, note: "6.2× more likely together in acute digestive infections" },
      { label: "Fever + Vomiting + Abdominal pain", lift: 5.1, note: "5.1× more likely together in acute systemic and GI illness" }
    ]
  }
};

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2300);
}

function setView(view) {
  activeView = view;
  $$(".view").forEach(v => v.classList.toggle("active", v.id === `view-${view}`));
  $$(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  $$(".mobile-nav button[data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  $("#crumbTitle").textContent = view === "finder" ? "Find a specialist" : "Healthcare gaps";
  window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}
$$("[data-view]").forEach(b => b.addEventListener("click", () => setView(b.dataset.view)));

function initTheme() {
  const saved = localStorage.getItem("symptomap-theme");
  if (saved) document.documentElement.dataset.theme = saved;
  syncThemeLabel();
  $("#themeToggle").addEventListener("click", toggleTheme);
  $("#mobileTheme").addEventListener("click", toggleTheme);
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("symptomap-theme", next);
  syncThemeLabel();
}

function syncThemeLabel() {
  const dark = document.documentElement.dataset.theme === "dark";
  $("#themeLabel").textContent = dark ? "Light mode" : "Dark mode";
  $("#themeIcon").textContent = dark ? "☼" : "◐";
  $("#mobileTheme").innerHTML = `<span>${dark ? "☼" : "◐"}</span>${dark ? "Light" : "Theme"}`;
}

function fillFilters() {
  const regions = [...new Set(data.cities.map(c => c.province))].sort((a, b) => a.localeCompare(b));
  for (const r of regions) {
    const op = document.createElement("option");
    op.value = r;
    op.textContent = r;
    $("#provinceFilter").append(op);
  }
  const cities = [...data.cities].sort((a, b) => a.city_display.localeCompare(b.city_display));
  for (const c of cities) {
    for (const sel of ["#gapCityFilter", "#doctorCity"]) {
      const op = document.createElement("option");
      op.value = c.city;
      op.textContent = c.city_display;
      $(sel).append(op);
    }
  }
  const specs = [...new Map(data.doctors.map(d => [d.specialty, d.specialty_display])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  for (const [key, label] of specs) {
    const op = document.createElement("option");
    op.value = key;
    op.textContent = label;
    $("#doctorSpecialty").append(op);
  }
}

function paintOverview() {
  const cities = regionCities();
  const hubCities = cities.filter(isHub);
  const regional = cities.filter(c => !isHub(c));
  const allCount = cities.reduce((s, c) => s + number(c, "total_listed_doctors"), 0);
  const hubCount = hubCities.reduce((s, c) => s + number(c, "total_listed_doctors"), 0);
  const restCount = regional.reduce((s, c) => s + number(c, "total_listed_doctors"), 0);
  const share = allCount ? (hubCount / allCount) * 100 : 0;
  const hubAvg = hubCities.length ? hubCount / hubCities.length : 0;
  const regAvg = regional.length ? restCount / regional.length : 0;
  const ratio = regAvg ? hubAvg / regAvg : 0;
  const gapCount = data.gaps.filter(g => activeRegion === "All" || g.province === activeRegion).length;

  animateNumber($("#hubShare"), share, v => `${v.toFixed(1)}%`, 760);
  $("#hubCountLabel").textContent = hubCities.length;
  $("#cityCoverageLabel").textContent = `${cities.length} cities`;
  $("#regionalGapLabel").textContent = `${regional.length} regional cities`;
  $("#otherCityLabel").textContent = `${regional.length} regional cities`;
  animateNumber($("#totalListings"), allCount, v => fmt(Math.round(v)), 740);
  animateNumber($("#totalGaps"), gapCount, v => fmt(Math.round(v)), 620);
  $("#heroDescription").textContent = hubCities.length
    ? `Across ${cities.length} cities in this snapshot, ${hubCities.length} major hubs account for ${share.toFixed(1)}% of ${fmt(allCount)} listed doctors while ${regional.length} regional cities share the rest.`
    : `This province has ${regional.length} covered regional cities with ${fmt(allCount)} listed doctors in this snapshot.`;

  paintHeroWaffle(share);
  animateNumber($("#hubAverage"), Math.round(hubAvg), v => fmt(Math.round(v)), 700);
  animateNumber($("#regionalAverage"), Math.round(regAvg), v => fmt(Math.round(v)), 700);
  if (ratio) animateNumber($("#scaleRatio"), ratio, v => `${v.toFixed(1)}×`, 720);
  else $("#scaleRatio").textContent = "—";
  $("#hubBar").style.width = `${hubAvg ? 100 : 0}%`;
  $("#regionalBar").style.width = `${hubAvg ? Math.max(4, (regAvg / hubAvg) * 100) : 0}%`;

  for (const fn of [
    () => paintFeeStrip(cities),
    () => paintMap(cities),
    () => paintMatrix(cities),
    () => paintGapList(),
    () => paintStory(),
    () => paintCensusSpotlight(cities),
    () => paintCensus(cities),
    () => paintSimulator(),
    () => refreshTsneForRegion()
  ]) {
    try { fn(); } catch (err) { console.error("[SymptoMap] Section error:", err); }
  }
}

function paintFeeStrip(cities) {
  const citySet = new Set(cities.map(c => c.city));
  const fees = data.doctors
    .filter(d => citySet.has(d.city) && Number(d.fee_mid_pkr) > 0)
    .map(d => Number(d.fee_mid_pkr))
    .sort((a, b) => a - b);

  if (!fees.length) {
    $("#feeStrip").innerHTML = "";
    $("#feeStripLegend").innerHTML = "<span>No listed fees in this selection.</span>";
    $("#medianFeeLabel").textContent = "—";
    return;
  }
  const med = fees[Math.floor(fees.length / 2)];
  const low = fees.filter(f => f <= 1500).length;
  const mid = fees.filter(f => f > 1500 && f <= 3000).length;
  const high = fees.filter(f => f > 3000).length;
  const n = fees.length;
  const pLow = (low / n) * 100;
  const pMid = (mid / n) * 100;
  const pHigh = (high / n) * 100;

  $("#medianFeeLabel").textContent = `Median PKR ${fmt(Math.round(med))}`;
  $("#feeStrip").innerHTML =
    `<span class="fee-seg-low" style="width:${pLow.toFixed(1)}%" title="Up to PKR 1,500: ${pLow.toFixed(0)}%"></span>` +
    `<span class="fee-seg-mid" style="width:${pMid.toFixed(1)}%" title="PKR 1,501–3,000: ${pMid.toFixed(0)}%"></span>` +
    `<span class="fee-seg-high" style="width:${pHigh.toFixed(1)}%" title="Above PKR 3,000: ${pHigh.toFixed(0)}%"></span>`;
  $("#feeStripLegend").innerHTML =
    `<span><i class="fee-dot" style="background:var(--accent)"></i>≤1,500 (${pLow.toFixed(0)}%)</span>` +
    `<span><i class="fee-dot" style="background:#7AB8FF"></i>1,501–3,000 (${pMid.toFixed(0)}%)</span>` +
    `<span><i class="fee-dot" style="background:var(--avoid)"></i>&gt;3,000 (${pHigh.toFixed(0)}%)</span>`;
}

const PK_PROVINCES = [{"name":"Balochistan","code":"Balochistan","rings":[[[66.69,24.91],[66.99,25.01],[67.22,25.45],[67.46,25.72],[67.46,26.03],[67.18,26.62],[67.24,27.43],[67.46,27.83],[67.84,27.86],[68.43,28.22],[68.53,28.37],[69.4,28.41],[69.34,28.52],[69.56,28.73],[69.5,28.86],[69.73,29.12],[69.76,29.25],[69.57,29.42],[69.59,29.6],[69.74,29.7],[69.95,30.03],[70.03,30.23],[69.94,30.31],[70.07,30.56],[70.05,30.68],[70.22,30.84],[70.25,31.07],[70.25,31.41],[70.05,31.32],[69.95,31.46],[69.98,31.79],[69.91,31.81],[69.85,32.0],[69.7,31.99],[69.58,31.86],[69.27,31.92],[68.89,31.61],[68.8,31.62],[68.59,31.83],[68.33,31.77],[68.18,31.84],[68.03,31.66],[67.58,31.53],[67.62,31.42],[67.8,31.41],[67.79,31.34],[67.48,31.24],[67.14,31.24],[67.07,31.34],[66.89,31.29],[66.4,30.89],[66.31,30.58],[66.36,30.27],[66.26,30.08],[66.38,29.95],[66.23,29.85],[65.13,29.57],[64.43,29.58],[64.12,29.44],[63.64,29.52],[62.51,29.42],[60.88,29.86],[61.31,29.42],[61.37,29.2],[61.79,28.67],[61.98,28.54],[62.45,28.43],[62.63,28.26],[62.81,28.27],[62.78,27.98],[62.86,27.6],[62.8,27.29],[62.99,27.24],[63.22,27.3],[63.34,27.17],[63.26,27.12],[63.18,26.66],[62.45,26.61],[62.28,26.5],[62.2,26.28],[62.05,26.36],[61.82,26.25],[61.74,25.89],[61.79,25.78],[61.64,25.75],[61.59,25.3],[61.59,25.24],[61.75,25.18],[61.69,25.05],[62.05,25.14],[62.15,25.26],[62.3,25.09],[62.37,25.12],[62.37,25.23],[62.51,25.28],[63.5,25.2],[63.67,25.37],[64.16,25.34],[64.46,25.21],[64.61,25.25],[64.63,25.15],[64.7,25.14],[64.71,25.26],[64.8,25.31],[65.24,25.28],[65.36,25.35],[65.68,25.3],[66.27,25.41],[66.51,25.36],[66.36,25.46],[66.17,25.42],[66.18,25.5],[66.35,25.53],[66.6,25.42],[66.61,25.27],[66.76,25.18],[66.69,24.91]]]},{"name":"Sindh","code":"Sindh","rings":[[[66.69,24.91],[66.7,24.84],[67.05,24.8],[67.17,24.72],[67.16,24.53],[67.46,23.91],[67.8,23.77],[67.89,23.86],[68.02,23.73],[68.06,23.85],[68.15,23.83],[68.38,23.97],[68.75,23.95],[68.76,24.28],[68.86,24.21],[68.93,24.27],[69.01,24.22],[69.6,24.27],[69.73,24.16],[70.03,24.15],[70.13,24.28],[70.51,24.39],[70.58,24.38],[70.62,24.21],[70.85,24.21],[70.94,24.32],[71.07,24.35],[71.11,24.41],[71.02,24.43],[70.99,24.55],[71.06,24.71],[70.89,25.12],[70.65,25.38],[70.64,25.68],[70.25,25.7],[70.06,25.93],[70.13,26.55],[70.01,26.6],[69.77,26.58],[69.46,26.76],[69.52,27.15],[69.96,27.57],[70.11,27.83],[69.86,28.07],[69.79,28.38],[69.51,28.47],[69.37,28.4],[68.53,28.37],[68.43,28.22],[67.84,27.86],[67.46,27.83],[67.24,27.43],[67.18,26.62],[67.46,26.03],[67.46,25.72],[67.22,25.45],[66.99,25.01],[66.69,24.91]]]},{"name":"Gilgit-Baltistan","code":"GB","rings":[[[75.49,34.61],[75.89,34.58],[76.04,34.71],[76.33,34.7],[76.53,34.85],[76.77,34.86],[77.01,35.05],[77.45,35.18],[77.81,35.47],[77.75,35.52],[77.4,35.46],[76.68,35.81],[76.66,35.92],[76.28,35.86],[76.17,35.99],[76.01,36.02],[76.06,36.4],[75.77,36.74],[75.51,36.71],[75.43,36.9],[75.16,36.99],[74.93,36.93],[74.68,37.0],[74.05,36.82],[73.78,36.89],[73.7,36.86],[73.87,36.75],[73.88,36.67],[73.35,36.71],[73.13,36.66],[72.85,36.33],[72.55,36.17],[72.57,35.84],[73.13,35.82],[73.12,35.71],[73.22,35.61],[73.76,35.46],[73.7,35.33],[73.75,35.19],[74.21,35.04],[74.53,35.08],[74.64,34.88],[74.86,34.75],[75.27,34.72],[75.49,34.61]]]},{"name":"Azad Kashmir","code":"AJK","rings":[[[74.12,35.09],[74.07,34.92],[73.97,34.82],[73.74,34.77],[73.66,34.55],[73.43,34.53],[73.39,34.32],[73.55,33.88],[73.59,33.09],[73.87,33.03],[74.34,32.8],[74.31,33.0],[74.16,33.03],[73.98,33.2],[74.16,33.44],[74.15,33.53],[73.98,33.64],[73.99,33.75],[74.22,33.85],[74.29,33.97],[73.88,34.06],[74.0,34.18],[73.96,34.28],[73.8,34.34],[73.84,34.45],[73.98,34.64],[74.31,34.75],[75.03,34.6],[75.49,34.61],[75.27,34.72],[74.86,34.75],[74.64,34.88],[74.53,35.08],[74.12,35.09]]]},{"name":"Khyber Pakhtunkhwa","code":"KPK","rings":[[[70.25,31.07],[70.42,31.13],[70.53,31.26],[70.76,31.21],[70.87,31.37],[70.85,31.6],[71.02,31.8],[71.17,32.23],[71.31,32.34],[71.3,32.46],[71.12,32.63],[71.12,32.85],[71.46,32.98],[71.42,33.17],[71.57,33.17],[71.63,33.06],[71.71,33.07],[71.72,33.32],[71.94,33.46],[72.02,33.7],[72.23,33.76],[72.24,33.87],[72.45,34.0],[72.54,34.0],[72.62,33.88],[72.74,33.94],[72.86,33.74],[73.16,33.82],[73.47,34.06],[73.39,34.32],[73.43,34.53],[73.66,34.55],[73.74,34.77],[73.97,34.82],[74.07,34.92],[74.1,35.1],[73.71,35.24],[73.76,35.46],[73.22,35.61],[73.12,35.71],[73.13,35.82],[72.68,35.8],[72.54,35.87],[72.57,36.19],[72.85,36.33],[73.11,36.64],[73.35,36.71],[73.81,36.65],[73.9,36.7],[73.86,36.76],[73.7,36.86],[72.62,36.81],[72.24,36.72],[71.81,36.42],[71.65,36.46],[71.61,36.34],[71.19,36.03],[71.47,35.83],[71.54,35.69],[71.51,35.61],[71.65,35.43],[71.53,35.29],[71.61,35.2],[71.48,34.95],[71.1,34.7],[71.08,34.56],[70.97,34.55],[71.0,34.43],[71.14,34.34],[71.12,34.12],[70.84,33.94],[70.37,33.95],[69.98,34.06],[69.87,33.99],[69.93,33.79],[70.12,33.71],[70.15,33.51],[70.3,33.34],[69.94,33.1],[69.52,33.07],[69.48,32.99],[69.62,32.94],[69.63,32.8],[69.51,32.72],[69.51,32.56],[69.27,32.42],[69.25,32.09],[69.38,31.86],[69.87,31.98],[69.84,31.92],[69.98,31.79],[69.95,31.46],[70.05,31.32],[70.25,31.41],[70.25,31.07]]]},{"name":"Punjab","code":"Punjab","rings":[[[69.4,28.42],[69.56,28.47],[69.79,28.38],[69.86,28.07],[70.11,27.83],[70.28,27.99],[70.46,28.03],[70.59,27.93],[70.7,27.71],[70.86,27.71],[71.19,27.86],[71.66,27.89],[71.83,27.98],[71.9,28.19],[72.15,28.41],[72.31,28.78],[72.87,29.04],[73.19,29.53],[73.32,29.95],[73.89,30.18],[73.89,30.33],[73.81,30.4],[73.86,30.45],[74.07,30.64],[74.23,30.66],[74.58,31.07],[74.69,31.08],[74.67,31.14],[74.5,31.17],[74.61,31.46],[74.51,31.81],[74.9,32.08],[75.22,32.1],[75.39,32.29],[75.08,32.5],[74.69,32.5],[74.62,32.6],[74.67,32.82],[74.53,32.74],[74.36,32.78],[73.87,33.03],[73.61,33.07],[73.55,33.88],[73.47,34.06],[73.15,33.81],[73.3,33.69],[73.13,33.49],[73.01,33.65],[72.81,33.62],[72.79,33.69],[72.89,33.73],[72.74,33.94],[72.62,33.88],[72.47,34.0],[72.28,33.9],[72.23,33.76],[72.02,33.7],[71.94,33.45],[71.72,33.32],[71.71,33.07],[71.63,33.06],[71.57,33.17],[71.42,33.17],[71.46,32.98],[71.12,32.85],[71.12,32.63],[71.3,32.46],[71.31,32.34],[71.17,32.23],[71.02,31.8],[70.85,31.6],[70.87,31.37],[70.78,31.22],[70.53,31.26],[70.42,31.13],[70.27,31.08],[70.22,30.84],[70.05,30.68],[70.07,30.56],[69.94,30.31],[70.03,30.21],[69.74,29.7],[69.59,29.6],[69.57,29.41],[69.76,29.23],[69.5,28.86],[69.56,28.73],[69.34,28.52],[69.4,28.42]]]},{"name":"Islamabad Capital Territory","code":"ICT","rings":[[[72.89,33.73],[72.79,33.69],[72.81,33.62],[73.01,33.65],[73.11,33.49],[73.29,33.68],[73.15,33.81],[72.89,33.73]]]}];

// Cosine-corrected projection for Pakistan (lon 60.88..77.81, lat 23.73..37.00, cos 30.4 deg = 0.8625)
function project(lon, lat) {
  const x = 68 + (lon - 60.88) * 0.8625 * 29.0;
  const y = 26 + (37.0 - lat) * 29.0;
  return [Number(x.toFixed(1)), Number(y.toFixed(1))];
}

function provincePath(rings) {
  return rings.map(ring => "M " + ring.map(([lon, lat]) => project(lon, lat).join(",")).join(" L ") + " Z").join(" ");
}

function paintMap(cities) {
  const host = $("#pakistanMap");
  const tooltip = $("#mapTooltip");
  const censusByCity = new Map(data.census.map(c => [norm(c.city), c]));
  // Ensure Karachi includes all 7 PBS 2023 districts (including Keamari = 20,382,881) even if an older server instance is cached
  const khi = censusByCity.get("karachi");
  if (khi && Number(khi.population_2023) < 19000000) {
    censusByCity.set("karachi", { ...khi, population_2023: "20382881", pbs_district: "Karachi Division (7-district sum)" });
  }
  const max = Math.max(...cities.map(c => number(c, "total_listed_doctors")), 1);

  let html = `<svg viewBox="0 0 560 440" preserveAspectRatio="xMidYMid meet">`;
  html += `<defs>
    <radialGradient id="hubGlowMain" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#38BDF8" stop-opacity=".65"/><stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/></radialGradient>
    <filter id="pkGlow" x="-15%" y="-15%" width="130%" height="130%"><feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#020617" flood-opacity=".55"/></filter>
  </defs>`;
  // Subtle twinkling space-atlas dots & lat/lon grid
  [64, 68, 72, 76].forEach(lon => { const [x] = project(lon, 30); html += `<path class="map-grid" d="M${x},14 V426"/>`; });
  [25, 29, 33, 36].forEach(lat => { const [, y] = project(65, lat); html += `<path class="map-grid" d="M24,${y} H536"/>`; });

  // Real geoBoundaries province polygons for Pakistan with crisp elevation shadow
  html += `<g class="map-provinces" filter="url(#pkGlow)">`;
  for (const p of PK_PROVINCES) {
    const active = activeRegion !== "All" && p.code === activeRegion;
    html += `<path class="map-province ${active ? "active" : ""}" d="${provincePath(p.rings)}"><title>${esc(p.name)}</title></path>`;
  }
  html += `</g>`;

  // Subtle province watermarks + Arabian Sea caption
  const watermarks = [
    ["BALOCHISTAN", 64.9, 28.0],
    ["SINDH", 69.1, 26.7],
    ["PUNJAB", 72.1, 29.4],
    ["GILGIT-BALTISTAN", 74.6, 35.7]
  ];
  html += `<g class="map-watermarks" aria-hidden="true">`;
  for (const [label, lon, lat] of watermarks) {
    const [wx, wy] = project(lon, lat);
    html += `<text class="province-watermark" x="${wx}" y="${wy}" text-anchor="middle">${label}</text>`;
  }
  html += `<text class="sea-watermark" x="132" y="408" text-anchor="middle">ARABIAN SEA</text></g>`;

  const labelSet = new Set([...cities].sort((a, b) => number(b, "total_listed_doctors") - number(a, "total_listed_doctors")).slice(0, 9).map(c => c.city));
  // Pass 1: draw regional circles first (warm amber), then major hub circles (glowing electric cyan/blue) on top
  const ordered = [...cities].sort((a, b) => Number(isHub(a)) - Number(isHub(b)));
  const shouldPop = !mapPoppedOnce;
  const labels = [];
  let hubRippleIdx = 0;
  for (let idx = 0; idx < ordered.length; idx++) {
    const c = ordered[idx];
    const lat = number(c, "latitude"), lon = number(c, "longitude");
    if (!lat || !lon) continue;
    const [x, y] = project(lon, lat);
    const radius = 4.2 + Math.sqrt(number(c, "total_listed_doctors") / max) * 14.5;
    const fill = isHub(c) ? "#38BDF8" : "#FFB830";
    const strokeCol = isHub(c) ? "#E0F2FE" : "#0B132B";
    const isSel = selectedMapCity === c.city ? "selected" : "";
    const popCls = shouldPop ? "pop-in" : "";
    const delayMs = Math.min(540, idx * 14);
    if (isHub(c)) {
      const rDelay = (hubRippleIdx++ * 0.48).toFixed(2);
      html += `<circle cx="${x}" cy="${y}" r="${(radius * 2.1).toFixed(1)}" fill="url(#hubGlowMain)" pointer-events="none"></circle>`;
      html += `<circle class="hub-ripple" cx="${x}" cy="${y}" r="${radius.toFixed(1)}" style="--rd:${rDelay}s;stroke:#38BDF8" aria-hidden="true"></circle>`;
    }
    html += `<g tabindex="0" role="button" data-city="${esc(c.city)}" aria-label="${esc(c.city_display)}, ${fmt(c.total_listed_doctors)} listed doctors">` +
      `<circle class="city-marker ${popCls} ${isSel}" style="--cd:${delayMs}ms" cx="${x}" cy="${y}" r="${radius.toFixed(1)}" fill="${fill}" fill-opacity=".92" stroke="${strokeCol}" stroke-width="1.6"></circle></g>`;
    if (labelSet.has(c.city)) {
      const offsets = {
        peshawar: [-14, -9, "end"],
        islamabad: [15, -12, "start"],
        rawalpindi: [-14, 14, "end"],
        lahore: [18, 4, "start"],
        faisalabad: [-14, 6, "end"],
        multan: [-14, 14, "end"],
        karachi: [-18, 4, "end"],
        hyderabad: [11, 14, "start"],
        quetta: [-11, -8, "end"]
      };
      const [dx, dy, anchor] = offsets[c.city] || [lon > 72 ? 8 : -8, -7, lon > 72 ? "start" : "end"];
      labels.push(`<text class="city-label ${isHub(c) ? "major" : ""}" x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${anchor}">${esc(c.city_display)}</text>`);
    }
  }
  mapPoppedOnce = true;
  // Pass 2: draw all labels above every circle so nothing obscures text
  html += `<g class="map-labels" aria-hidden="true">${labels.join("")}</g></svg>`;
  host.innerHTML = html;

  const bySlug = new Map(cities.map(c => [c.city, c]));
  $$("g[data-city]", host).forEach(g => {
    const c = bySlug.get(g.dataset.city);
    if (!c) return;
    const ctx = censusByCity.get(norm(c.city_display)) || censusByCity.get(norm(c.city)) || {};
    const showTip = e => {
      const rect = host.getBoundingClientRect();
      const pop = ctx.population_2023 ? `${(Number(ctx.population_2023) / 1e6).toFixed(2)}M district pop.` : "No district match";
      tooltip.innerHTML = `<strong>${esc(c.city_display)}</strong> · ${esc(c.province)}<br>${fmt(c.total_listed_doctors)} doctors · ${fmt(c.specialties_covered)} specialties<br>Median fee PKR ${fmt(c.median_fee_pkr)} · ${pop}`;
      tooltip.style.display = "block";
      const left = Math.min(rect.width - 210, Math.max(8, e.clientX - rect.left + 12));
      const top = Math.max(8, e.clientY - rect.top - 58);
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    };
    g.addEventListener("mousemove", showTip);
    g.addEventListener("mouseleave", () => { tooltip.style.display = "none"; });
    g.addEventListener("click", () => selectCityFromMap(c, ctx));
    g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectCityFromMap(c, ctx); } });
  });
}

function selectCityFromMap(c, ctx) {
  selectedMapCity = c.city;
  selectedGapCity = c.city;
  $("#gapCityFilter").value = c.city;
  const bar = $("#selectedCityBar");
  const pop = ctx?.population_2023 ? `${(Number(ctx.population_2023) / 1e6).toFixed(2)}M (${esc(ctx.pbs_district)})` : "Not mapped";
  bar.innerHTML = `<div><strong>${esc(c.city_display)}, ${esc(c.province)}</strong><div class="selected-city-meta"><span>${fmt(c.total_listed_doctors)} listed doctors</span><span>${fmt(c.specialties_covered)} specialties</span><span>${fmt(c.missing_common_specialties)} missing common specialties</span><span>Median PKR ${fmt(c.median_fee_pkr)}</span><span>2023 Pop: ${pop}</span></div></div>` +
    `<div class="selected-city-actions"><button class="mini-btn" id="jumpCityFinder">View doctors</button><button class="mini-btn subtle" id="clearCitySel">Clear</button></div>`;
  bar.classList.remove("hidden");
  $("#jumpCityFinder").onclick = () => { $("#doctorCity").value = c.city; $("#doctorSpecialty").value = "All"; setView("finder"); paintDoctors(); };
  $("#clearCitySel").onclick = () => { selectedMapCity = null; selectedGapCity = "All"; $("#gapCityFilter").value = "All"; bar.classList.add("hidden"); paintMap(regionCities()); paintMatrix(regionCities()); };
  paintMap(regionCities());
  paintMatrix(regionCities());
}

function paintMatrix(cities) {
  const regionalSorted = [...cities]
    .filter(c => !isHub(c))
    .sort((a, b) => number(b, "missing_common_specialties") - number(a, "missing_common_specialties") || number(a, "total_listed_doctors") - number(b, "total_listed_doctors"));

  let rows = regionalSorted.slice(0, 8);
  if (selectedGapCity !== "All") {
    const pinned = data.cities.find(c => c.city === selectedGapCity);
    if (pinned && !rows.some(r => r.city === pinned.city)) {
      rows = [pinned, ...rows.slice(0, 7)];
    }
  }

  const gaps = data.gaps.filter(g => activeRegion === "All" || g.province === activeRegion);
  const counts = new Map();
  for (const g of gaps) counts.set(g.missing_specialty, (counts.get(g.missing_specialty) || 0) + 1);
  const specs = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]);
  const missing = new Set(data.gaps.map(g => `${g.city}|${g.missing_specialty}`));

  const SHORT_HEADER = {
    "gastroenterologist": "Gastro-<br>enterologist",
    "dermatologist": "Dermato-<br>logist",
    "cosmetologist": "Cosmeto-<br>logist",
    "psychologist": "Psycho-<br>logist",
    "cardiologist": "Cardio-<br>logist",
    "neurologist": "Neuro-<br>logist"
  };
  let html = '<div class="matrix-header"></div>';
  for (const s of specs) {
    const rawLabel = data.gaps.find(g => g.missing_specialty === s)?.specialty_display || s;
    const label = SHORT_HEADER[s] || esc(rawLabel).replace(" ", "<br>");
    html += `<div class="matrix-header" title="${esc(rawLabel)}">${label}</div>`;
  }
  for (let i = 0; i < rows.length; i++) {
    const c = rows[i];
    const isSel = selectedGapCity === c.city;
    html += `<div class="matrix-city"><span class="matrix-rank">${String(i + 1).padStart(2, "0")}</span><button data-city="${esc(c.city)}" title="Select ${esc(c.city_display)}">${esc(c.city_display)}</button></div>`;
    for (const s of specs) {
      const absent = missing.has(`${c.city}|${s}`);
      html += `<div class="matrix-cell ${absent ? "missing" : "present"} ${isSel ? "selected-row" : ""}" title="${esc(c.city_display)} · ${esc(s)} · ${absent ? "No listing found" : "Listing found"}">${absent ? "!" : "✓"}</div>`;
    }
  }
  $("#coverageMatrix").innerHTML = html;
  $$("#coverageMatrix button[data-city]").forEach(b => {
    b.onclick = () => {
      selectedGapCity = b.dataset.city;
      $("#gapCityFilter").value = selectedGapCity;
      paintMatrix(regionCities());
    };
  });
}

function paintGapList() {
  const items = data.gaps.filter(g => activeRegion === "All" || g.province === activeRegion);
  const counts = new Map();
  for (const g of items) {
    let x = counts.get(g.missing_specialty);
    if (!x) counts.set(g.missing_specialty, x = { slug: g.missing_specialty, label: g.specialty_display, n: 0 });
    x.n++;
  }
  const rows = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 7);
  $("#specialtyGapList").innerHTML = rows.map(x =>
    `<div class="gap-list-row"><div><div class="gap-name">${esc(x.label)}</div><div class="gap-cities">cities without a listing</div></div><div class="gap-count">${x.n}</div></div>`
  ).join("") || '<div class="small-note">No missing common specialties in this province.</div>';
}

function paintStory() {
  const story = STORIES[activeStory];
  $$(".story-tab").forEach(t => {
    const on = t.dataset.story === activeStory;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", on ? "true" : "false");
  });

  $("#storyLeftTitle").textContent = story.title;
  $("#storyLeftSub").textContent = story.sub;
  const maxLift = 8.4;
  $("#storyPairBars").innerHTML = story.pairs.map((p, i) =>
    `<div class="pair-bar-item"><div class="pair-bar-top"><span>${esc(p.label)}</span><b>${p.lift.toFixed(1)}× stronger link</b></div>` +
    `<div class="pair-bar-track"><span style="width:${Math.min(100, (p.lift / maxLift) * 100).toFixed(0)}%;--bd:${i * 90}ms"></span></div>` +
    `<div class="pair-bar-sub">${esc(p.note)}</div></div>`
  ).join("");

  $("#storyExamples").innerHTML = story.examples.map(ex => `<span class="example-chip">${esc(ex)}</span>`).join("");

  if (!story.pills.includes(activeSymptom)) activeSymptom = story.defaultSymptom;
  $("#symptomPills").innerHTML = story.pills.map(s =>
    `<button class="sym-pill ${s === activeSymptom ? "active" : ""}" data-sym="${esc(s)}">${esc(s)}</button>`
  ).join("");
  $$("#symptomPills .sym-pill").forEach(b => {
    b.onclick = () => { activeSymptom = b.dataset.sym; paintCompanionBars(); $$("#symptomPills .sym-pill").forEach(x => x.classList.toggle("active", x.dataset.sym === activeSymptom)); };
  });
  paintCompanionBars();

  // Right panel: Missing cities for this story's specialist
  const cities = regionCities();
  const missingSet = new Set(data.gaps.filter(g => g.missing_specialty === story.specialty).map(g => g.city));
  const missingCities = cities.filter(c => missingSet.has(c.city)).sort((a, b) => a.city_display.localeCompare(b.city_display));
  const total = cities.length || 1;
  const covered = total - missingCities.length;
  const covPct = (covered / total) * 100;
  const misPct = (missingCities.length / total) * 100;

  $("#storyRightTitle").textContent = `${story.specialtyLabel} coverage across ${cities.length} cities`;
  $("#storyRightSub").textContent = `Blue shows cities with at least one listed ${story.specialtyLabel.toLowerCase()}. Coral shows cities with no listing.`;
  $("#storyMissingCount").textContent = `${missingCities.length} of ${cities.length}`;
  $("#storyMissingLabel").textContent = `cities have no listed ${story.specialtyLabel.toLowerCase()}`;
  $("#storyCoveredLbl").textContent = `Listed in ${covered} cities`;
  $("#storyMissingLbl").textContent = `Missing in ${missingCities.length}`;
  $("#storyCoveredSeg").style.width = `${covPct.toFixed(1)}%`;
  $("#storyMissingSeg").style.width = `${misPct.toFixed(1)}%`;

  $("#storyMissingCities").innerHTML = missingCities.length
    ? missingCities.map((c, i) => `<button class="missing-city-chip" style="--md:${Math.min(480, i * 26)}ms" data-city="${esc(c.city)}" title="Inspect ${esc(c.city_display)}">${esc(c.city_display)}</button>`).join("")
    : `<span class="example-chip">All cities in this province have at least one listed ${esc(story.specialtyLabel.toLowerCase())}.</span>`;

  $$("#storyMissingCities .missing-city-chip").forEach(b => {
    b.onclick = () => {
      const c = data.cities.find(x => x.city === b.dataset.city);
      if (c) {
        const ctx = data.census.find(x => norm(x.city) === norm(c.city_display));
        selectCityFromMap(c, ctx);
        $(".map-row").scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
  });

  $("#storyFindBtn").textContent = `Find listed ${story.specialtyLabel}s →`;
  $("#storyFindBtn").onclick = () => {
    $("#doctorCity").value = "All";
    $("#doctorSpecialty").value = story.specialty;
    setView("finder");
    paintDoctors();
  };
}

function paintCompanionBars() {
  const key = norm(activeSymptom);
  let rows = (data.symptom_companions?.[key] || []).map(r => ({
    symptom: r.symptom,
    shared: Number(r.shared_diseases)
  }));
  if (!rows.length && data.cooccurrence) {
    rows = data.cooccurrence
      .filter(r => norm(r.symptom_a) === key && Number(r.is_diagonal) === 0 && Number(r.shared_diseases) > 0)
      .sort((a, b) => Number(b.shared_diseases) - Number(a.shared_diseases))
      .slice(0, 5)
      .map(r => ({ symptom: r.symptom_b, shared: Number(r.shared_diseases) }));
  }
  if (!rows.length && data.diseases) {
    const counts = new Map();
    for (const d of data.diseases) {
      const syms = String(d.top_symptoms_list || "").split(",").map(norm).filter(Boolean);
      if (!syms.includes(key)) continue;
      for (const s of syms) {
        if (s !== key) counts.set(s, (counts.get(s) || 0) + 1);
      }
    }
    rows = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([symptom, shared]) => ({ symptom, shared }));
  }
  const maxVal = Math.max(...rows.map(r => r.shared), 1);
  $("#companionBars").innerHTML = rows.length
    ? rows.map((r, i) =>
        `<div class="comp-row"><span class="comp-name">${esc(r.symptom)}</span><div class="comp-track"><span style="width:${((r.shared / maxVal) * 100).toFixed(0)}%;--bd:${i * 65}ms"></span></div><span class="comp-val">${r.shared} conditions</span></div>`
      ).join("")
    : `<div class="micro-note">No co-occurrence rows for "${esc(activeSymptom)}".</div>`;
}

function paintCensusSpotlight(cities) {
  const censusByCity = new Map(data.census.map(c => [norm(c.city), c]));
  const khi = censusByCity.get("karachi");
  if (khi && Number(khi.population_2023) < 19000000) {
    censusByCity.set("karachi", { ...khi, population_2023: "20382881", pbs_district: "Karachi Division (7-district sum)" });
  }

  const candidates = cities
    .filter(c => !isHub(c))
    .map(c => {
      const ctx = censusByCity.get(norm(c.city_display)) || censusByCity.get(norm(c.city));
      const fac = getPublicFacility(c.city);
      if (!ctx || !Number(ctx.population_2023) || !fac.isExact) return null;
      const pop = Number(ctx.population_2023);
      return { city: c, ctx, fac, pop, osmPer100k: fac.osmFacilities / (pop / 100000), bedsPer100k: fac.govtBeds ? fac.govtBeds / (pop / 100000) : null };
    })
    .filter(Boolean);

  // Pick 3 largest districts with thin mapped infrastructure (pop >= 3M first)
  const big = candidates.filter(x => x.pop >= 3000000 && x.fac.osmFacilities <= 20).sort((a, b) => a.osmPer100k - b.osmPer100k);
  const top3 = (big.length >= 3 ? big : candidates.sort((a, b) => a.osmPer100k - b.osmPer100k)).slice(0, 3);

  $("#censusSpotlight").innerHTML = top3.map(({ city: c, fac, pop, bedsPer100k }) => {
    const popM = (pop / 1e6).toFixed(2);
    const govtLine = fac.govtBeds
      ? `${fmt(fac.govtHospitals)} govt hospitals · ${fmt(fac.govtBeds)} govt beds (${bedsPer100k.toFixed(1)} per 100k)`
      : `${fmt(fac.osmHospitals)} mapped hospitals · ${fmt(fac.osmFacilities)} total facilities (Dec 2026 OSM)`;
    return `<article class="spotlight-card"><div class="spotlight-head"><strong>${esc(c.city_display)}</strong><span>${esc(c.province)}</span></div>` +
      `<div class="spotlight-nums"><span class="spotlight-pop">${popM}M people</span><span class="spotlight-docs">${fmt(fac.osmFacilities)} mapped facilities</span></div>` +
      `<div class="spotlight-sub">${govtLine}</div></article>`;
  }).join("");
}

function paintCensus(cities) {
  const host = $("#perCapitaBars");
  if (!host) return;
  $$(".infra-tab").forEach(b => {
    const on = b.dataset.infra === activeInfra;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });

  const censusByCity = new Map(data.census.map(c => [norm(c.city), c]));
  const khi = censusByCity.get("karachi");
  if (khi && Number(khi.population_2023) < 19000000) {
    censusByCity.set("karachi", { ...khi, population_2023: "20382881", pbs_district: "Karachi Division (7-district sum)" });
  }

  const matched = cities
    .map(c => {
      const ctx = censusByCity.get(norm(c.city_display)) || censusByCity.get(norm(c.city));
      const fac = getPublicFacility(c.city);
      if (!ctx || !Number(ctx.population_2023) || !fac.isExact) return null;
      const pop = Number(ctx.population_2023);
      return {
        city: c,
        ctx,
        fac,
        pop,
        osmPer100k: fac.osmFacilities / (pop / 100000),
        bedsPer100k: fac.govtBeds != null ? fac.govtBeds / (pop / 100000) : null
      };
    })
    .filter(Boolean);

  const setTxt = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };

  if (activeInfra === "beds") {
    setTxt("#infraChartTitle", "Official government hospital beds per 100,000 residents (BOS Punjab)");
    setTxt("#infraChartSub", "Punjab official government hospital bed capacity compared with PBS 2023 district population (exact district matches).");
    setTxt("#infraFootNote", "Source: Bureau of Statistics Punjab (official govt hospitals & beds) ÷ PBS 2023 Census.");

    const withBeds = matched.filter(x => x.bedsPer100k != null);
    const hubs = withBeds.filter(x => isHub(x.city)).sort((a, b) => b.bedsPer100k - a.bedsPer100k).slice(0, 3);
    const bigReg = withBeds.filter(x => !isHub(x.city) && x.pop >= 2500000).sort((a, b) => a.bedsPer100k - b.bedsPer100k).slice(0, 5);
    const regList = bigReg.length ? bigReg : withBeds.filter(x => !isHub(x.city)).sort((a, b) => a.bedsPer100k - b.bedsPer100k).slice(0, 5);
    const maxRate = Math.max(...[...hubs, ...regList].map(x => x.bedsPer100k), 1);

    const rowHtml = (x, idx, cls) => {
      const w = Math.max(2.5, (x.bedsPer100k / maxRate) * 100);
      return `<div class="pc-row"><div class="pc-city"><strong>${esc(x.city.city_display)}</strong><small>${(x.pop / 1e6).toFixed(2)}M pop · ${fmt(x.fac.govtHospitals)} govt hospitals · ${fmt(x.fac.govtBeds)} beds</small></div>` +
        `<div class="pc-track"><span class="pc-fill ${cls}" style="width:${w.toFixed(1)}%;--bd:${idx * 55}ms"></span></div>` +
        `<div class="pc-val">${x.bedsPer100k.toFixed(1)} <small>govt beds / 100k</small></div></div>`;
    };
    let html = hubs.map((x, i) => rowHtml(x, i, "hub")).join("");
    if (hubs.length && regList.length) html += `<div class="pc-divider">LARGE PUNJAB DISTRICTS WITH LOWEST GOVT BED DENSITY</div>`;
    html += regList.map((x, i) => rowHtml(x, hubs.length + i, "reg")).join("");
    host.innerHTML = html || `<div class="micro-note">Official BOS Punjab bed records apply to Punjab districts. Switch Province to Punjab or All provinces to view.</div>`;
    return;
  }

  // Default: HOT OSM Dec 2026 Mapped Hospitals & Clinics across all 38 cities
  setTxt("#infraChartTitle", "Mapped hospitals & clinics per 100,000 residents (Dec 2026)");
  setTxt("#infraChartSub", "All covered districts using HOT OpenStreetMap health facilities (Dec 2026, excluding pharmacies) and PBS 2023 population.");
  setTxt("#infraFootNote", "Source: HOT OSM Health Facilities (Dec 2026, HDX) ÷ PBS 2023 Census — public + private mapped facilities, not Oladoc listings.");

  const hubs = matched.filter(x => isHub(x.city)).sort((a, b) => b.osmPer100k - a.osmPer100k).slice(0, 3);
  const bigReg = matched.filter(x => !isHub(x.city) && x.pop >= 2500000).sort((a, b) => a.osmPer100k - b.osmPer100k).slice(0, 5);
  const regList = bigReg.length ? bigReg : matched.filter(x => !isHub(x.city)).sort((a, b) => a.osmPer100k - b.osmPer100k).slice(0, 5);
  const maxRate = Math.max(...[...hubs, ...regList].map(x => x.osmPer100k), 0.5);

  const rowHtml = (x, idx, cls) => {
    const w = Math.max(2.5, (x.osmPer100k / maxRate) * 100);
    return `<div class="pc-row"><div class="pc-city"><strong>${esc(x.city.city_display)}</strong><small>${(x.pop / 1e6).toFixed(2)}M pop · ${fmt(x.fac.osmFacilities)} mapped facilities (${fmt(x.fac.osmHospitals)} hospitals)</small></div>` +
      `<div class="pc-track"><span class="pc-fill ${cls}" style="width:${w.toFixed(1)}%;--bd:${idx * 55}ms"></span></div>` +
      `<div class="pc-val">${x.osmPer100k.toFixed(2)} <small>facilities / 100k</small></div></div>`;
  };
  let html = hubs.map((x, i) => rowHtml(x, i, "hub")).join("");
  if (hubs.length && regList.length) html += `<div class="pc-divider">LARGE DISTRICTS WITH LOWEST MAPPED FACILITY DENSITY (2.5M+ POP)</div>`;
  html += regList.map((x, i) => rowHtml(x, hubs.length + i, "reg")).join("");
  host.innerHTML = html || `<div class="micro-note">No exact district matches in this province filter.</div>`;
}

function cityTableDialog() {
  const censusByCity = new Map(data.census.map(c => [norm(c.city), c]));
  const khi = censusByCity.get("karachi");
  if (khi && Number(khi.population_2023) < 19000000) {
    censusByCity.set("karachi", { ...khi, population_2023: "20382881", pbs_district: "Karachi Division (7-district sum)" });
  }
  const rows = [...regionCities()]
    .map(c => ({ city: c, fac: getPublicFacility(c.city), ctx: censusByCity.get(norm(c.city_display)) || censusByCity.get(norm(c.city)) || {} }))
    .sort((a, b) => a.fac.osmFacilities - b.fac.osmFacilities);
  const html = `<p>All 38 cities comparing HOT OSM mapped facilities (Dec 2026), official BOS Punjab govt hospital beds, Oladoc online listings, and PBS 2023 Census district population.</p><div class="table-scroll"><table class="data-table"><thead><tr><th>CITY</th><th>PROVINCE</th><th class="num">2026 FACILITIES</th><th class="num">GOVT BEDS</th><th class="num">OLADOC</th><th class="num">2023 POP</th></tr></thead><tbody>` +
    rows.map(({ city: c, fac, ctx }) => `<tr><td>${esc(c.city_display)}</td><td>${esc(c.province)}</td><td class="num">${fmt(fac.osmFacilities)}</td><td class="num">${fac.govtBeds != null ? fmt(fac.govtBeds) : "—"}</td><td class="num">${fmt(c.total_listed_doctors)}</td><td class="num">${ctx.population_2023 ? fmt(ctx.population_2023) : "—"}</td></tr>`).join("") +
    `</tbody></table></div>`;
  openDialog("All 38 cities: public facilities & 2023 Census", html);
}

function finderReferences(query) {
  const q = norm(query);
  if (!q) return "";
  const hits = data.diseases.filter(d => norm(d.disease).includes(q) || norm(d.top_symptoms_list).includes(q)).slice(0, 4);
  if (!hits.length) return "";
  return `<b>Reference conditions (educational only)</b>${hits.map(d => `<span class="reference-chip">${esc(d.disease)}</span>`).join("")}`;
}

function paintDoctors(reset = true) {
  if (reset) shownDoctorCount = 12;
  const city = $("#doctorCity").value;
  const spec = $("#doctorSpecialty").value;
  const budget = Number($("#doctorBudget").value);
  const q = norm($("#doctorSearch").value);

  let matches = data.doctors.filter(d => (city === "All" || d.city === city) && (spec === "All" || d.specialty === spec));
  if (q) matches = matches.filter(d => [d.name, d.city_display, d.specialty_display, d.hospital].some(x => norm(x).includes(q)));
  const effFee = d => Number(d.fee_mid_pkr) || specialtyMedianFee.get(d.specialty) || 0;
  matches = matches.filter(d => { const fee = effFee(d); return budget >= 50000 || !fee || fee <= budget; });
  matches.sort((a, b) => (effFee(a) || Infinity) - (effFee(b) || Infinity));

  const total = matches.length;
  $("#resultCount").textContent = `${fmt(total)} ${total === 1 ? "result" : "results"}`;
  $("#resultsTitle").textContent = city === "All" ? "Online-listed specialists" : `Specialists in ${data.cities.find(c => c.city === city)?.city_display || city}`;

  $("#doctorResults").innerHTML = matches.slice(0, shownDoctorCount).map(d => {
    let feeHtml;
    if (d.fee_min_pkr && d.fee_max_pkr) {
      feeHtml = Number(d.fee_min_pkr) === Number(d.fee_max_pkr) ? `PKR ${fmt(d.fee_mid_pkr)}` : `PKR ${fmt(d.fee_min_pkr)} – ${fmt(d.fee_max_pkr)}`;
    } else if (specialtyMedianFee.has(d.specialty)) {
      feeHtml = `Est. PKR ${fmt(specialtyMedianFee.get(d.specialty))}<span class="fee-est-tag">Specialty median</span>`;
    } else {
      feeHtml = "Fee not listed";
    }
    const first = (d.name || "").replace(/^Dr\.?\s*/i, "").trim().slice(0, 1).toUpperCase() || "+";
    return `<article class="doctor-card"><div class="doctor-card-head"><div class="doctor-avatar">${esc(first)}</div><div><div class="doctor-name">${esc(d.name || "Doctor listing")}</div><div class="doctor-specialty">${esc(d.specialty_display)}</div></div></div>` +
      `<div class="doctor-meta"><div><span class="meta-icon">⌖</span><span>${esc(d.city_display)}</span></div><div><span class="meta-icon">⌂</span><span>${esc(d.hospital || "See linked listing for hospital")}</span></div></div>` +
      `<div class="doctor-card-foot"><div><div class="fee-label">CONSULTATION FEE</div><div class="fee-value">${feeHtml}</div></div><a class="listing-link" href="${esc(d.url)}" target="_blank" rel="noopener">Open listing ↗</a></div></article>`;
  }).join("");

  $("#noResults").classList.toggle("hidden", total > 0);
  $("#loadMoreWrap").classList.toggle("hidden", total <= shownDoctorCount);
  $("#shownResultsNote").textContent = `Showing ${fmt(Math.min(shownDoctorCount, total))} of ${fmt(total)} listings`;

  $(".reference-results")?.remove();
  const refs = finderReferences($("#issueSearch").value);
  if (refs) {
    const box = document.createElement("div");
    box.className = "reference-results";
    box.innerHTML = refs;
    $("#doctorResults").before(box);
  }
}

function openDialog(title, html) {
  $("#dialogTitle").textContent = title;
  $("#dialogBody").innerHTML = html;
  $("#dialogScrim").classList.remove("hidden");
  $("#dialogClose").focus();
  document.body.style.overflow = "hidden";
}

function closeDialog() {
  $("#dialogScrim").classList.add("hidden");
  document.body.style.overflow = "";
  $("#aboutButton").focus();
}

const aboutHtml = `<p>SymptoMap PK separates <b>public infrastructure context</b> (2023–2026) from its <b>online specialist referral prototype</b> (Dec 2026 Oladoc listings) and medical reference symptom patterns.</p>` +
  `<h3>Data layers (2023–2026)</h3>` +
  `<div class="dialog-row"><b>Public Infrastructure (Section 04):</b> HOT OpenStreetMap Health Facilities (Dec 2026, HDX — 4,331 mapped hospitals &amp; clinics nationwide) and Bureau of Statistics Punjab official Government Hospitals &amp; Beds (2023), paired with PBS 2023 Census (Karachi = 7 districts including Keamari).</div>` +
  `<div class="dialog-row"><b>Online Specialist Prototype (Find a Specialist):</b> Dec 2026 Oladoc listings demonstrate an India eSanjeevani-style online directory. Missing private fees (6.9%) display the specialty median estimate; private fees are never imputed onto government facilities.</div>` +
  `<div class="dialog-row"><b>Audit Note:</b> Lahore shows 0 Dentists in the raw Oladoc snapshot due to a source scrape gap.</div>` +
  `<div class="dialog-row"><b>Symptom Mining (Section 03):</b> Wikidata, NHS, and MedlinePlus reference data (1,248 conditions, 193 symptoms). Descriptive only — not medical diagnosis.</div>` +
  `<div class="dialog-row"><b>3D Manifolds &amp; Data Mining Lab (Sections 06–07):</b> Compares linear <b>3D PCA</b> vs. non-linear <b>3D t-SNE</b> &amp; <b>3D UMAP</b>; evaluates <b>Ward Hierarchical</b>, <b>K-Means</b>, <b>Louvain</b>, <b>DBSCAN</b>, and <b>HDBSCAN</b> (with outlier detection); and benchmarks <b>Apriori vs. FP-Growth</b> (<code>mlxtend</code>) across 1,248 symptom transactions.</div>`;

function districtDialog() {
  const rows = data.districts.slice().sort((a, b) => a.province.localeCompare(b.province) || a.pbs_district.localeCompare(b.pbs_district));
  const html = `<p>PBS 2023 Census Table 1 population records across all 132 districts.</p><div class="table-scroll"><table class="data-table"><thead><tr><th>DISTRICT</th><th>PROVINCE</th><th class="num">POPULATION</th><th class="num">URBAN %</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.pbs_district)}</td><td>${esc(r.province)}</td><td class="num">${fmt(r.population_2023)}</td><td class="num">${Number(r.urban_proportion_pct || 0).toFixed(1)}%</td></tr>`).join("")}</tbody></table></div>`;
  openDialog("PBS 2023 district populations", html);
}

function clustersDialog() {
  const rows = [...(data.clusters || [])].sort((a, b) => Number(b.disease_count) - Number(a.disease_count));
  const html = `<p>All 16 symptom groups discovered by Ward hierarchical clustering across 1,248 medical conditions (shown here for technical reference; the main page highlights 3 everyday groups).</p>` +
    `<div class="table-scroll"><table class="data-table"><thead><tr><th>SYMPTOM GROUP</th><th class="num">CONDITIONS</th><th>TOP SYMPTOMS</th></tr></thead><tbody>` +
    rows.map(r => `<tr><td>${esc(r.cluster_name)}</td><td class="num">${fmt(r.disease_count)}</td><td style="white-space:normal;max-width:260px">${esc(r.top_symptoms)}</td></tr>`).join("") +
    `</tbody></table></div>`;
  openDialog("All 16 clinical symptom groups", html);
}

$("#aboutButton").onclick = () => openDialog("Sources & limits", aboutHtml);
$("#footerAbout").onclick = () => openDialog("Sources & limits", aboutHtml);
$("#finderAbout").onclick = () => openDialog("Sources & limits", aboutHtml);
$("#allClustersBtn").onclick = clustersDialog;
$("#openCityTable").onclick = cityTableDialog;
$("#openDistricts").onclick = districtDialog;
$("#dialogClose").onclick = closeDialog;
$("#dialogScrim").onclick = e => { if (e.target === $("#dialogScrim")) closeDialog(); };
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#dialogScrim").classList.contains("hidden")) closeDialog(); });
$$(".panel-menu").forEach(b => b.onclick = () => openDialog("Chart notes", `<p>${esc(b.dataset.info)}</p>`));

$("#provinceFilter").addEventListener("change", () => {
  activeRegion = $("#provinceFilter").value;
  selectedMapCity = null;
  mapPoppedOnce = false;
  $("#selectedCityBar").classList.add("hidden");
  paintOverview();
});
$("#gapCityFilter").addEventListener("change", () => { selectedGapCity = $("#gapCityFilter").value; paintMatrix(regionCities()); });
$("#jumpToMap").onclick = () => $(".map-row").scrollIntoView({ behavior: "smooth", block: "center" });
$$(".story-tab").forEach(t => t.addEventListener("click", () => { activeStory = t.dataset.story; paintStory(); }));
$$(".infra-tab").forEach(b => b.addEventListener("click", () => { activeInfra = b.dataset.infra; paintCensus(regionCities()); }));
const simProtoBtn = $("#simTryPrototype");
if (simProtoBtn) simProtoBtn.onclick = () => { $("#doctorCity").value = "All"; $("#doctorSpecialty").value = "psychologist"; setView("finder"); paintDoctors(); };

$("#doctorCity").onchange = () => paintDoctors();
$("#doctorSpecialty").onchange = () => paintDoctors();
$("#doctorBudget").onchange = () => paintDoctors();
$("#doctorSearch").oninput = () => paintDoctors();
$("#issueSearch").oninput = () => paintDoctors();
$("#loadMore").onclick = () => { shownDoctorCount += 12; paintDoctors(false); };
$("#clearFilters").onclick = () => {
  $("#doctorCity").value = "All";
  $("#doctorSpecialty").value = "All";
  $("#doctorBudget").value = "50000";
  $("#doctorSearch").value = "";
  $("#issueSearch").value = "";
  paintDoctors();
};
const TELE_SPECS = new Set([
  "psychologist", "dietitian", "nutritionist", "dermatologist",
  "consultant-physician", "internal-medicine-specialist", "cardiologist",
  "gastroenterologist", "neurologist"
]);
const ROTATE_SPECS = new Set([
  "general-surgeon", "laparoscopic-surgeon", "orthopedic-surgeon", "urologist",
  "dentist", "physiotherapist", "gynecologist", "obstetrician", "child-specialist"
]);
const LOCAL_CORE_SPECS = new Set([
  "general-physician", "family-physician", "consultant-physician", "internal-medicine-specialist",
  "general-surgeon", "gynecologist", "obstetrician", "child-specialist", "dentist",
  "physiotherapist", "orthopedic-surgeon", "cardiologist", "psychologist",
  "dermatologist", "gastroenterologist", "neurologist", "urologist", "dietitian", "nutritionist"
]);

function paintSimulator() {
  const host = $("#simMap");
  if (!host || !data) return;
  const teleOn = $("#simTele")?.checked;
  const rotateOn = $("#simRotate")?.checked;
  const localOn = $("#simLocal")?.checked;

  const cities = regionCities();
  const hubs = (data.cities || []).filter(isHub);
  const censusByCity = new Map(data.census.map(c => [norm(c.city), c]));
  // Ensure Karachi includes all 7 PBS 2023 districts (including Keamari = 20,382,881) even if an older server instance is cached
  const khi = censusByCity.get("karachi");
  if (khi && Number(khi.population_2023) < 19000000) {
    censusByCity.set("karachi", { ...khi, population_2023: "20382881", pbs_district: "Karachi Division (7-district sum)" });
  }
  const scopedGaps = data.gaps.filter(g => activeRegion === "All" || g.province === activeRegion);

  const cityGapTotal = new Map();
  const cityGapCovered = new Map();
  let addressed = 0;

  for (const g of scopedGaps) {
    cityGapTotal.set(g.city, (cityGapTotal.get(g.city) || 0) + 1);
    const cObj = data.cities.find(c => c.city === g.city);
    const ctx = censusByCity.get(norm(cObj?.city_display || g.city)) || {};
    const pop = Number(ctx.population_2023 || 0);
    const hit =
      (teleOn && TELE_SPECS.has(g.missing_specialty)) ||
      (rotateOn && ROTATE_SPECS.has(g.missing_specialty) && pop >= 1500000) ||
      (localOn && LOCAL_CORE_SPECS.has(g.missing_specialty));
    if (hit) {
      addressed++;
      cityGapCovered.set(g.city, (cityGapCovered.get(g.city) || 0) + 1);
    }
  }

  const total = scopedGaps.length;
  const remaining = Math.max(0, total - addressed);
  const donePct = total ? (addressed / total) * 100 : 100;

  $("#simTotalGaps").textContent = fmt(total);
  animateNumber($("#simAddressed"), addressed, v => fmt(Math.round(v)), 480);
  animateNumber($("#simRemaining"), remaining, v => fmt(Math.round(v)), 480);
  $("#simDoneSeg").style.width = `${donePct.toFixed(1)}%`;
  $("#simOpenSeg").style.width = `${(100 - donePct).toFixed(1)}%`;

  const activeNames = [
    teleOn ? "telemedicine" : null,
    rotateOn ? "rotating specialists" : null,
    localOn ? "local medical pipeline" : null
  ].filter(Boolean);
  $("#simSummaryNote").textContent = activeNames.length
    ? (teleOn && rotateOn && localOn && remaining > 0
        ? `With all 3 levers, ${donePct.toFixed(0)}% of listed gaps (${fmt(addressed)} of ${fmt(total)}) are covered; ${fmt(remaining)} niche cosmetic & small-town tertiary surgical gaps stay open.`
        : `With ${activeNames.join(" + ")}, ${donePct.toFixed(0)}% of listed specialty gaps (${fmt(addressed)} of ${fmt(total)}) fall inside the target scope.`)
    : "No interventions selected. Turn on any model above to see which cities it connects.";

  // Draw glowing Kurzgesagt hub-to-spoke Pakistan scenario map (with PEW PEW light packets!)
  let html = `<svg viewBox="0 0 560 440" preserveAspectRatio="xMidYMid meet">`;
  html += `<defs>
    <radialGradient id="simHubGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#38BDF8" stop-opacity=".75"/><stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/></radialGradient>
    <radialGradient id="simMintGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#34D399" stop-opacity=".65"/><stop offset="100%" stop-color="#34D399" stop-opacity="0"/></radialGradient>
    <radialGradient id="simCoralGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#FF5E7E" stop-opacity=".55"/><stop offset="100%" stop-color="#FF5E7E" stop-opacity="0"/></radialGradient>
    <filter id="simPkShadow" x="-15%" y="-15%" width="130%" height="130%"><feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#020617" flood-opacity=".6"/></filter>
  </defs>`;
  // Subtle coordinate grid + twinkling stars
  [64, 68, 72, 76].forEach(lon => { const [x] = project(lon, 30); html += `<path class="map-grid" d="M${x},14 V426"/>`; });
  [25, 29, 33, 36].forEach(lat => { const [, y] = project(65, lat); html += `<path class="map-grid" d="M24,${y} H536"/>`; });

  html += `<g class="map-provinces" filter="url(#simPkShadow)">`;
  for (const p of PK_PROVINCES) {
    const active = activeRegion !== "All" && p.code === activeRegion;
    html += `<path class="map-province ${active ? "active" : ""}" d="${provincePath(p.rings)}"></path>`;
  }
  html += `</g>`;
  html += `<text class="sea-watermark" x="132" y="408" text-anchor="middle" aria-hidden="true">ARABIAN SEA</text>`;

  // Arc color adapts to active strategy: cyan (telemedicine), amber (rotating), mint (all / local)
  const arcCls = localOn ? "mint" : (!teleOn && rotateOn ? "amber" : "");
  const packetColor = localOn ? "#34D399" : (!teleOn && rotateOn ? "#FFB830" : "#22D3EE");

  const arcs = [];
  const packets = [];
  const halos = [];
  const nodes = [];
  const hubLabels = [];
  const hubOffsets = {
    karachi: [-14, 4, "end"],
    lahore: [14, 4, "start"],
    islamabad: [13, -10, "start"],
    multan: [-12, 12, "end"],
    peshawar: [-12, -8, "end"],
    faisalabad: [-12, 4, "end"],
    rawalpindi: [-12, 12, "end"]
  };

  let arcIdx = 0;
  let alertIdx = 0;
  for (const c of cities) {
    const lat = number(c, "latitude"), lon = number(c, "longitude");
    if (!lat || !lon) continue;
    const [x, y] = project(lon, lat);
    if (isHub(c)) {
      halos.push(`<circle cx="${x}" cy="${y}" r="22" fill="url(#simHubGlow)"></circle>`);
      halos.push(`<circle class="sim-hub-ring" cx="${x}" cy="${y}" r="8.5" style="animation-delay:${(arcIdx * 0.35).toFixed(2)}s"></circle>`);
      nodes.push(`<circle class="sim-node" cx="${x}" cy="${y}" r="7.5" fill="#38BDF8" stroke="#E0F2FE" stroke-width="2"><title>${esc(c.city_display)} (Major Hub)</title></circle>`);
      const off = hubOffsets[c.city];
      if (off) {
        hubLabels.push(`<text class="sim-label" x="${(x + off[0]).toFixed(1)}" y="${(y + off[1]).toFixed(1)}" text-anchor="${off[2]}">${esc(c.city_display)}</text>`);
      }
      continue;
    }
    const tot = cityGapTotal.get(c.city) || 0;
    const cov = cityGapCovered.get(c.city) || 0;
    const isConnected = cov > 0;
    const isFullyCovered = tot === 0 || cov >= tot;

    if (isConnected && hubs.length) {
      let nearest = hubs[0], bestD = Infinity;
      for (const h of hubs) {
        const d = Math.hypot(number(h, "longitude") - lon, number(h, "latitude") - lat);
        if (d < bestD) { bestD = d; nearest = h; }
      }
      const [hx, hy] = project(number(nearest, "longitude"), number(nearest, "latitude"));
      const mx = (hx + x) / 2;
      const my = (hy + y) / 2 - Math.min(34, Math.hypot(hx - x, hy - y) * 0.28);
      const pathD = `M${hx},${hy} Q${mx.toFixed(1)},${my.toFixed(1)} ${x},${y}`;
      const pid = `simArc_${arcIdx++}`;
      arcs.push(`<path class="sim-arc-glow ${arcCls}" d="${pathD}"/>`);
      arcs.push(`<path id="${pid}" class="sim-arc ${arcCls}" d="${pathD}"/>`);
      if (motionOn()) {
        const dur = (1.3 + (arcIdx % 5) * 0.22).toFixed(2);
        const begin = ((arcIdx % 7) * 0.22).toFixed(2);
        packets.push(`<circle r="3.2" fill="${packetColor}" opacity=".95"><animateMotion dur="${dur}s" begin="${begin}s" repeatCount="indefinite" path="${pathD}"/></circle>`);
      }
    }

    const fill = isFullyCovered ? "#34D399" : (isConnected ? "#6EE7B7" : "#FF5E7E");
    const r = isConnected ? 5.6 : 5.0;
    if (isConnected || isFullyCovered) {
      halos.push(`<circle cx="${x}" cy="${y}" r="13" fill="url(#simMintGlow)"></circle>`);
    } else if (tot >= 10 && alertIdx < 8) {
      halos.push(`<circle cx="${x}" cy="${y}" r="12" fill="url(#simCoralGlow)"></circle>`);
      halos.push(`<circle class="sim-alert-ring" cx="${x}" cy="${y}" r="5.5" style="animation-delay:${(alertIdx++ * 0.35).toFixed(2)}s"></circle>`);
    }
    const note = tot === 0 ? "No common specialty gaps" : `${cov} of ${tot} gaps targeted in scenario`;
    nodes.push(`<circle class="sim-node" cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="#0B132B" stroke-width="1.5"><title>${esc(c.city_display)}: ${note}</title></circle>`);
  }

  html += `<g aria-hidden="true">${halos.join("")}${arcs.join("")}${packets.join("")}</g><g>${nodes.join("")}</g><g aria-hidden="true">${hubLabels.join("")}</g></svg>`;
  host.innerHTML = html;
}

$("#motionToggle").onchange = e => {
  document.documentElement.classList.toggle("motion-on", e.target.checked);
  if (tsneState.initialized) requestTsneDraw();
};
["#simTele", "#simRotate", "#simLocal"].forEach(id => { const el = $(id); if (el) el.onchange = paintSimulator; });

/* ============================================================================
 * SECTION 06: ZERO-DEPENDENCY 3D t-SNE MULTI-FEATURE EXPLORER
 * ============================================================================ */
const TSNE_PALETTE = [
  "#38BDF8", "#FB7185", "#34D399", "#FBBF24", "#A78BFA", "#2DD4BF",
  "#F97316", "#60A5FA", "#F472B6", "#4ADE80", "#E879F9", "#FACC15",
  "#22D3EE", "#FB923C", "#818CF8", "#A3E635"
];

const PROVINCE_COLORS = {
  "Punjab": "#38BDF8",
  "Sindh": "#F472B6",
  "KPK": "#34D399",
  "Balochistan": "#FBBF24",
  "ICT": "#A78BFA"
};

const tsneState = {
  initialized: false,
  mode: "diseases",        // "diseases" | "cities"
  proj: "tsne",            // "tsne" | "umap" | "pca"
  colorBy: "cluster",      // mode-dependent
  points: [],              // normalized + raw 3D points for active dataset
  projected: [],           // cached screen projections for hit-testing
  selectedId: null,
  hoveredId: null,
  isolatedGroup: null,
  neighbors: [],           // [{ point, dist }]
  autoRotate: true,
  showLabels: true,
  rotY: 0.62,
  rotX: 0.36,
  zoom: 1.08,
  targetRotY: 0.62,
  targetRotX: 0.36,
  targetZoom: 1.08,
  dragging: false,
  dragMoved: false,
  lastX: 0,
  lastY: 0,
  velY: 0,
  velX: 0,
  rafId: null,
  inViewport: true,
  needsDraw: true
};

const PROJ_LABELS = {
  tsne: { title: "3D t-SNE", axes: ["t-SNE 1", "t-SNE 2", "t-SNE 3"] },
  umap: { title: "3D UMAP", axes: ["UMAP 1", "UMAP 2", "UMAP 3"] },
  pca:  { title: "3D PCA",  axes: ["PC 1", "PC 2", "PC 3"] }
};

function heatColor(t) {
  const u = Math.max(0, Math.min(1, t));
  // Teal (#22D3EE) -> Gold (#FACC15) -> Coral (#FB7185)
  let r, g, b;
  if (u < 0.5) {
    const k = u * 2;
    r = Math.round(34 + (250 - 34) * k);
    g = Math.round(211 + (204 - 211) * k);
    b = Math.round(238 + (21 - 238) * k);
  } else {
    const k = (u - 0.5) * 2;
    r = Math.round(250 + (251 - 250) * k);
    g = Math.round(204 + (113 - 204) * k);
    b = Math.round(21 + (133 - 21) * k);
  }
  return `rgb(${r},${g},${b})`;
}

function getTsneColorOptions(mode) {
  if (mode === "cities") {
    return [
      { value: "tier", label: "City tier (Hub vs Regional)" },
      { value: "hdbscan", label: "HDBSCAN (density + outliers)" },
      { value: "dbscan", label: "DBSCAN (eps=1.8 + outliers)" },
      { value: "ward", label: "Ward hierarchical (k=3)" },
      { value: "kmeans", label: "K-Means (k=3)" },
      { value: "province", label: "Province" },
      { value: "gaps", label: "Missing specialty gaps" }
    ];
  }
  return [
    { value: "cluster", label: "Ward 16 clinical groups" },
    { value: "hdbscan", label: "HDBSCAN (19 + noise)" },
    { value: "dbscan", label: "DBSCAN (23 + noise)" },
    { value: "kmeans", label: "K-Means (k=16)" },
    { value: "louvain", label: "Louvain graph community" },
    { value: "symptoms", label: "Symptom count (heat)" },
    { value: "category", label: "MedlinePlus category" }
  ];
}

function normalizeTriplets(rawList, key) {
  if (!rawList.length) return;
  let mx = 0, my = 0, mz = 0, cnt = 0;
  for (const p of rawList) {
    const c = p.rawCoords[key];
    if (c) { mx += c[0]; my += c[1]; mz += c[2]; cnt++; }
  }
  if (!cnt) return;
  mx /= cnt; my /= cnt; mz /= cnt;
  let span = 0.0001;
  for (const p of rawList) {
    const c = p.rawCoords[key];
    if (c) span = Math.max(span, Math.abs(c[0] - mx), Math.abs(c[1] - my), Math.abs(c[2] - mz));
  }
  const inv = 1 / span;
  for (const p of rawList) {
    const c = p.rawCoords[key] || [0, 0, 0];
    p.normCoords[key] = [(c[0] - mx) * inv, (c[1] - my) * inv, (c[2] - mz) * inv];
  }
}

function read3D(row, prefix, fallback) {
  const a = Number(row[`${prefix}_1`]);
  const b = Number(row[`${prefix}_2`]);
  const c = Number(row[`${prefix}_3`]);
  if (isFinite(a) && isFinite(b) && isFinite(c)) return [a, b, c];
  return fallback;
}

function buildTsneDataset(mode) {
  const raw = [];
  if (mode === "cities") {
    const censusByCity = new Map((data.census || []).map(c => [norm(c.city), c]));
    const khi = censusByCity.get("karachi");
    if (khi && Number(khi.population_2023) < 19000000) {
      censusByCity.set("karachi", { ...khi, population_2023: "20382881", pbs_district: "Karachi Division (7-district sum)" });
    }
    const maxDocs = Math.max(...(data.cities || []).map(c => number(c, "total_listed_doctors")), 1);
    const maxGaps = Math.max(...(data.cities || []).map(c => number(c, "missing_common_specialties")), 1);
    for (const c of (data.cities || [])) {
      const ts = read3D(c, "tsne_3d", null);
      if (!ts) continue;
      const um = read3D(c, "umap_3d", ts);
      const pc = read3D(c, "pca_3d", ts);
      const fac = getPublicFacility(c.city);
      const ctx = censusByCity.get(norm(c.city_display)) || censusByCity.get(norm(c.city)) || {};
      const docs = number(c, "total_listed_doctors");
      const gaps = number(c, "missing_common_specialties");
      const hub = isHub(c);
      raw.push({
        id: c.city,
        label: c.city_display,
        searchKey: norm(c.city_display),
        rawCoords: { tsne: ts, umap: um, pca: pc },
        normCoords: {},
        rx: ts[0], ry: ts[1], rz: ts[2],
        tier: hub ? "Major Hub (Tier 1)" : "Regional City (Tier 2)",
        isHub: hub,
        province: c.province || "Other",
        wardId: Number(c.ward_cluster ?? 0),
        kmeansId: Number(c.kmeans_cluster ?? 0),
        dbscanId: Number(c.dbscan_cluster ?? -1),
        hdbscanId: Number(c.hdbscan_cluster ?? -1),
        hdbscanProb: Number(c.hdbscan_prob ?? 0),
        docs,
        specialties: number(c, "specialties_covered"),
        gaps,
        medianFee: number(c, "median_fee_pkr"),
        avgFee: number(c, "avg_fee_pkr"),
        docsPerSpec: number(c, "doctors_per_specialty"),
        pop: Number(ctx.population_2023 || 0),
        osmFacilities: fac.osmFacilities,
        osmHospitals: fac.osmHospitals,
        baseRadius: 5.2 + Math.sqrt(docs / maxDocs) * 10.5,
        gapNorm: gaps / maxGaps,
        rawRow: c
      });
    }
  } else {
    const maxSym = Math.max(...(data.diseases || []).map(d => number(d, "symptom_count")), 1);
    for (let i = 0; i < (data.diseases || []).length; i++) {
      const d = data.diseases[i];
      const ts = read3D(d, "tsne_3d", null);
      if (!ts) continue;
      const um = read3D(d, "umap_3d", ts);
      const pc = read3D(d, "pca_3d", ts);
      const symCount = number(d, "symptom_count");
      raw.push({
        id: `d_${i}`,
        label: d.disease,
        searchKey: norm(d.disease),
        rawCoords: { tsne: ts, umap: um, pca: pc },
        normCoords: {},
        rx: ts[0], ry: ts[1], rz: ts[2],
        clusterId: Number(d.hier_cluster || 0),
        clusterName: d.cluster_name || `Cluster ${d.hier_cluster}`,
        kmeansId: Number(d.kmeans_cluster || 0),
        louvainId: Number(d.louvain_community || 0),
        dbscanId: Number(d.dbscan_cluster ?? -1),
        hdbscanId: Number(d.hdbscan_cluster ?? -1),
        hdbscanProb: Number(d.hdbscan_prob ?? 0),
        category: d.medlineplus_category || "Unmapped / Other",
        sources: d.sources || "",
        symCount,
        symptoms: String(d.top_symptoms_list || "").split(",").map(s => s.trim()).filter(Boolean),
        baseRadius: 2.8 + Math.min(3.4, Math.sqrt(symCount) * 0.82),
        symNorm: Math.min(1, (symCount - 2) / Math.max(1, Math.min(14, maxSym) - 2)),
        rawRow: d
      });
    }
  }

  for (const k of ["tsne", "umap", "pca"]) normalizeTriplets(raw, k);
  const pKey = tsneState.proj;
  for (const p of raw) {
    const nc = p.normCoords[pKey] || [0, 0, 0];
    const rc = p.rawCoords[pKey] || [0, 0, 0];
    p.x = p.tx = nc[0];
    p.y = p.ty = nc[1];
    p.z = p.tz = nc[2];
    p.rx = rc[0]; p.ry = rc[1]; p.rz = rc[2];
  }
  return raw;
}

function setTsneProjection(proj) {
  tsneState.proj = proj;
  $$("[data-tsne-proj]").forEach(b => {
    const on = b.dataset.tsneProj === proj;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  for (const p of tsneState.points) {
    const nc = p.normCoords[proj] || [0, 0, 0];
    const rc = p.rawCoords[proj] || [0, 0, 0];
    p.tx = nc[0]; p.ty = nc[1]; p.tz = nc[2];
    if (!motionOn()) { p.x = p.tx; p.y = p.ty; p.z = p.tz; }
    p.rx = rc[0]; p.ry = rc[1]; p.rz = rc[2];
  }
  const sel = tsneState.points.find(p => p.id === tsneState.selectedId) || null;
  tsneState.neighbors = sel ? computeNearestNeighbors(sel, 5) : [];
  updateTsneMetaBadge();
  paintTsneInspector(sel);
  requestTsneDraw();
}

function applyTsneColors() {
  const mode = tsneState.mode;
  const colorBy = tsneState.colorBy;
  const pts = tsneState.points;

  if (mode === "cities") {
    for (const p of pts) {
      p.isNoise = false;
      if (colorBy === "province") {
        p.groupKey = p.province;
        p.groupLabel = p.province;
        p.color = PROVINCE_COLORS[p.province] || "#94A3B8";
      } else if (colorBy === "gaps") {
        p.groupKey = p.gaps === 0 ? "0 gaps" : (p.gaps <= 5 ? "1–5 gaps" : (p.gaps <= 12 ? "6–12 gaps" : "13+ gaps"));
        p.groupLabel = p.groupKey;
        p.color = heatColor(p.gapNorm);
      } else if (colorBy === "dbscan" || colorBy === "hdbscan") {
        const cid = colorBy === "dbscan" ? p.dbscanId : p.hdbscanId;
        if (cid === -1) {
          p.isNoise = true;
          p.groupKey = "Outlier / Noise (-1)";
          p.groupLabel = "Outlier / Noise (-1)";
          p.color = "#F43F5E";
        } else {
          p.groupKey = cid === 0 ? "Mid-Tier Hub Core" : `Dense Regional Core #${cid}`;
          p.groupLabel = p.groupKey;
          p.color = cid === 0 ? "#38BDF8" : "#34D399";
        }
      } else if (colorBy === "ward" || colorBy === "kmeans") {
        const cid = colorBy === "ward" ? p.wardId : p.kmeansId;
        p.groupKey = `${colorBy === "ward" ? "Ward" : "K-Means"} Cluster #${cid + 1}`;
        p.groupLabel = p.groupKey;
        p.color = TSNE_PALETTE[cid % TSNE_PALETTE.length];
      } else {
        p.groupKey = p.tier;
        p.groupLabel = p.tier;
        p.color = p.isHub ? "#38BDF8" : "#FFB830";
      }
    }
  } else {
    // Build stable top MedlinePlus categories or Louvain communities
    const catCounts = new Map();
    if (colorBy === "category") {
      for (const p of pts) {
        if (p.category !== "Unmapped / Other") {
          catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
        }
      }
    }
    const topCats = [...catCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 11).map(x => x[0]);
    const catIdx = new Map(topCats.map((c, i) => [c, i]));

    const louvCounts = new Map();
    if (colorBy === "louvain") {
      for (const p of pts) louvCounts.set(p.louvainId, (louvCounts.get(p.louvainId) || 0) + 1);
    }
    const topLouv = [...louvCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);
    const louvIdx = new Map(topLouv.map((c, i) => [c, i]));

    for (const p of pts) {
      p.isNoise = false;
      if (colorBy === "hdbscan" || colorBy === "dbscan") {
        const cid = colorBy === "hdbscan" ? p.hdbscanId : p.dbscanId;
        if (cid === -1) {
          p.isNoise = true;
          p.groupKey = "Noise / Outlier (-1)";
          p.groupLabel = "Noise / Outlier (-1)";
          p.color = "#64748B";
        } else {
          p.groupKey = `${colorBy === "hdbscan" ? "HDB" : "DB"} #${cid + 1}`;
          p.groupLabel = `${colorBy.toUpperCase()} Cluster #${cid + 1}`;
          p.color = TSNE_PALETTE[cid % TSNE_PALETTE.length];
        }
      } else if (colorBy === "symptoms") {
        p.groupKey = p.symCount <= 3 ? "2–3 symptoms" : (p.symCount <= 6 ? "4–6 symptoms" : (p.symCount <= 10 ? "7–10 symptoms" : "11+ symptoms"));
        p.groupLabel = p.groupKey;
        p.color = heatColor(p.symNorm);
      } else if (colorBy === "kmeans") {
        p.groupKey = `K-${p.kmeansId + 1}`;
        p.groupLabel = `K-Means #${p.kmeansId + 1}`;
        p.color = TSNE_PALETTE[p.kmeansId % TSNE_PALETTE.length];
      } else if (colorBy === "louvain") {
        if (louvIdx.has(p.louvainId)) {
          p.groupKey = `Comm #${p.louvainId}`;
          p.groupLabel = `Louvain #${p.louvainId}`;
          p.color = TSNE_PALETTE[louvIdx.get(p.louvainId) % TSNE_PALETTE.length];
        } else {
          p.groupKey = "Small communities";
          p.groupLabel = "Small communities";
          p.color = "#64748B";
        }
      } else if (colorBy === "category") {
        if (catIdx.has(p.category)) {
          p.groupKey = p.category;
          p.groupLabel = p.category;
          p.color = TSNE_PALETTE[catIdx.get(p.category) % TSNE_PALETTE.length];
        } else {
          p.groupKey = "Other / Unmapped";
          p.groupLabel = "Other / Unmapped";
          p.color = "#64748B";
        }
      } else {
        p.groupKey = p.clusterName;
        p.groupLabel = p.clusterName;
        p.color = TSNE_PALETTE[(Math.max(1, p.clusterId) - 1) % TSNE_PALETTE.length];
      }
    }
  }
}

function paintTsneLegend() {
  const counts = new Map();
  const colors = new Map();
  for (const p of tsneState.points) {
    counts.set(p.groupKey, (counts.get(p.groupKey) || 0) + 1);
    if (!colors.has(p.groupKey)) colors.set(p.groupKey, p.color);
  }
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const iso = tsneState.isolatedGroup;
  const clearBtn = $("#tsneClearGroup");
  const filterBadge = $("#tsneActiveFilter");

  if (clearBtn) clearBtn.classList.toggle("hidden", !iso);
  if (filterBadge) {
    if (iso) {
      filterBadge.textContent = `Filtered: ${iso} ×`;
      filterBadge.classList.remove("hidden");
    } else {
      filterBadge.classList.add("hidden");
    }
  }

  const host = $("#tsneLegend");
  if (!host) return;
  host.innerHTML = entries.map(([key, n]) => {
    const active = iso === key ? "active" : "";
    const dim = iso && iso !== key ? "dimmed" : "";
    return `<button class="tsne-legend-pill ${active} ${dim}" data-group="${esc(key)}">` +
      `<span class="tsne-swatch" style="background:${colors.get(key)}"></span>` +
      `<span>${esc(key)}</span><span class="tsne-legend-count">${n}</span></button>`;
  }).join("");

  $$(".tsne-legend-pill", host).forEach(btn => {
    btn.onclick = () => {
      const g = btn.dataset.group;
      tsneState.isolatedGroup = tsneState.isolatedGroup === g ? null : g;
      paintTsneLegend();
      requestTsneDraw();
    };
  });
}

function computeNearestNeighbors(target, k = 5) {
  if (!target) return [];
  const scored = [];
  for (const p of tsneState.points) {
    if (p.id === target.id) continue;
    const d = Math.hypot(p.rx - target.rx, p.ry - target.ry, p.rz - target.rz);
    scored.push({ point: p, dist: d });
  }
  scored.sort((a, b) => a.dist - b.dist);
  return scored.slice(0, k);
}

function selectTsnePoint(pointId, focusCamera = false) {
  const pt = tsneState.points.find(p => p.id === pointId) || null;
  tsneState.selectedId = pt ? pt.id : null;
  tsneState.neighbors = pt ? computeNearestNeighbors(pt, 5) : [];

  if (pt && focusCamera) {
    // Gently aim camera so the selected point rotates toward the front hemisphere
    const yaw = Math.atan2(-pt.x, Math.max(0.05, Math.hypot(pt.x, pt.z)));
    tsneState.targetRotY = yaw + 0.32;
    tsneState.targetRotX = Math.max(-0.85, Math.min(0.85, pt.y * 0.55 + 0.2));
  }
  paintTsneInspector(pt);
  requestTsneDraw();
}

function paintTsneQuickPicks() {
  const host = $("#tsneQuickChips");
  if (!host) return;
  const picks = tsneState.mode === "cities"
    ? ["Karachi", "Lahore", "Islamabad", "Quetta", "Rahim Yar Khan", "Muzaffargarh"]
    : ["asthma", "major depressive disorder", "dengue fever", "heart failure", "acute pancreatitis", "migraine"];
  const found = picks
    .map(name => tsneState.points.find(p => p.searchKey === norm(name)) || tsneState.points.find(p => p.searchKey.includes(norm(name))))
    .filter(Boolean);

  host.innerHTML = found.map(p =>
    `<button class="sym-pill ${p.id === tsneState.selectedId ? "active" : ""}" data-pick="${esc(p.id)}">${esc(p.label)}</button>`
  ).join("");
  $$(".sym-pill", host).forEach(b => {
    b.onclick = () => {
      selectTsnePoint(b.dataset.pick, true);
      paintTsneQuickPicks();
    };
  });
}

function paintTsneInspector(pt) {
  const detail = $("#tsneDetailCard");
  const nbrHost = $("#tsneNeighborsList");
  const featHost = $("#tsneFeatureSummary");
  if (!detail || !nbrHost || !featHost) return;

  paintTsneQuickPicks();

  const axLabels = PROJ_LABELS[tsneState.proj]?.axes || ["t-SNE 1", "t-SNE 2", "t-SNE 3"];
  const fmtDensity = p => {
    const dbTxt = p.dbscanId === -1 ? "Outlier (-1)" : `#${p.dbscanId + 1}`;
    const hdbTxt = p.hdbscanId === -1 ? "Outlier (-1)" : `#${p.hdbscanId + 1} (${Math.round(p.hdbscanProb * 100)}%)`;
    return `DBSCAN ${dbTxt} · HDBSCAN ${hdbTxt}`;
  };

  if (!pt) {
    detail.innerHTML = `<div class="micro-note" style="margin:0">Click any point in the 3D manifold to inspect its coordinates, density cluster, and nearest neighbors.</div>`;
    nbrHost.innerHTML = `<div class="micro-note" style="margin:0">No point selected yet.</div>`;
  } else if (tsneState.mode === "cities") {
    const popTxt = pt.pop ? `${(pt.pop / 1e6).toFixed(2)}M` : "—";
    detail.innerHTML =
      `<div class="tsne-detail-head"><div class="tsne-detail-title">${esc(pt.label)}</div>` +
      `<span class="tsne-detail-badge"><i class="tsne-swatch" style="background:${pt.color}"></i>${esc(pt.province)}</span></div>` +
      `<div class="tsne-coord-strip">` +
        `<div class="tsne-coord-box"><span>${axLabels[0]}</span><b>${pt.rx.toFixed(2)}</b></div>` +
        `<div class="tsne-coord-box"><span>${axLabels[1]}</span><b>${pt.ry.toFixed(2)}</b></div>` +
        `<div class="tsne-coord-box"><span>${axLabels[2]}</span><b>${pt.rz.toFixed(2)}</b></div>` +
      `</div>` +
      `<div class="tsne-stat-grid">` +
        `<div class="tsne-stat-item"><span>Listed doctors</span><b>${fmt(pt.docs)}</b></div>` +
        `<div class="tsne-stat-item"><span>Specialties</span><b>${fmt(pt.specialties)} (${fmt(pt.gaps)} ${pt.gaps === 1 ? "gap" : "gaps"})</b></div>` +
        `<div class="tsne-stat-item"><span>Density clusters</span><b style="font-size:10.5px">${fmtDensity(pt)}</b></div>` +
        `<div class="tsne-stat-item"><span>2023 Pop / OSM</span><b>${popTxt} · ${fmt(pt.osmFacilities)} fac.</b></div>` +
      `</div>` +
      `<button class="primary-button" id="tsneCityFinderBtn" style="width:100%;height:34px">Find specialists in ${esc(pt.label)} →</button>`;

    const btn = $("#tsneCityFinderBtn");
    if (btn) {
      btn.onclick = () => {
        $("#doctorCity").value = pt.id;
        $("#doctorSpecialty").value = "All";
        setView("finder");
        paintDoctors();
      };
    }

    nbrHost.innerHTML = tsneState.neighbors.map(({ point: n, dist }) =>
      `<button class="tsne-nbr-btn" data-nbr="${esc(n.id)}">` +
        `<div class="tsne-nbr-left"><span class="tsne-swatch" style="background:${n.color}"></span>` +
        `<div style="min-width:0"><div class="tsne-nbr-name">${esc(n.label)}</div>` +
        `<span class="tsne-nbr-sub">${esc(n.province)} · ${fmt(n.docs)} docs · ${fmt(n.gaps)} ${n.gaps === 1 ? "gap" : "gaps"}</span></div></div>` +
        `<span class="tsne-nbr-dist">d=${dist.toFixed(2)}</span></button>`
    ).join("");
  } else {
    detail.innerHTML =
      `<div class="tsne-detail-head"><div class="tsne-detail-title">${esc(pt.label)}</div>` +
      `<span class="tsne-detail-badge"><i class="tsne-swatch" style="background:${pt.color}"></i>${esc(pt.clusterName)}</span></div>` +
      `<div class="tsne-coord-strip">` +
        `<div class="tsne-coord-box"><span>${axLabels[0]}</span><b>${pt.rx.toFixed(2)}</b></div>` +
        `<div class="tsne-coord-box"><span>${axLabels[1]}</span><b>${pt.ry.toFixed(2)}</b></div>` +
        `<div class="tsne-coord-box"><span>${axLabels[2]}</span><b>${pt.rz.toFixed(2)}</b></div>` +
      `</div>` +
      `<div class="tsne-stat-grid">` +
        `<div class="tsne-stat-item"><span>Tracked symptoms</span><b>${fmt(pt.symCount)} symptoms</b></div>` +
        `<div class="tsne-stat-item"><span>Density clusters</span><b style="font-size:10.5px">${fmtDensity(pt)}</b></div>` +
      `</div>` +
      `<div class="tsne-symptom-tags">${pt.symptoms.slice(0, 8).map(s => `<span class="tsne-symptom-tag">${esc(s)}</span>`).join("")}</div>`;

    nbrHost.innerHTML = tsneState.neighbors.map(({ point: n, dist }) =>
      `<button class="tsne-nbr-btn" data-nbr="${esc(n.id)}">` +
        `<div class="tsne-nbr-left"><span class="tsne-swatch" style="background:${n.color}"></span>` +
        `<div style="min-width:0"><div class="tsne-nbr-name">${esc(n.label)}</div>` +
        `<span class="tsne-nbr-sub">${esc(n.clusterName)} · ${fmt(n.symCount)} symptoms</span></div></div>` +
        `<span class="tsne-nbr-dist">d=${dist.toFixed(2)}</span></button>`
    ).join("");
  }

  $$(".tsne-nbr-btn", nbrHost).forEach(b => {
    b.onclick = () => selectTsnePoint(b.dataset.nbr, true);
  });

  // Feature pipeline metadata (projection-aware!)
  const mInfo = data.dm_summary?.manifolds?.[tsneState.mode]?.[tsneState.proj];
  const meta = data.tsne_meta?.[tsneState.mode];
  if (tsneState.mode === "cities") {
    const feats = meta?.features || [
      "Log Listed Doctors", "Specialties Covered", "Missing Gaps", "Median Fee",
      "Avg Fee", "Doctors / Specialty", "Log 2023 Pop", "Log OSM Facilities",
      "Log OSM Hospitals", "Doctors / 100k", "Facilities / 100k"
    ];
    featHost.innerHTML =
      `<strong>${esc(mInfo?.pipeline || "11 standardized healthcare features → 3D manifold")}</strong>` +
      `${esc(mInfo?.strength || "")}` +
      `<div class="tsne-feature-pills">${feats.slice(0, 8).map(f => `<span class="tsne-feature-pill">${esc(f)}</span>`).join("")}<span class="tsne-feature-pill">+3 more</span></div>`;
  } else {
    featHost.innerHTML =
      `<strong>${esc(mInfo?.pipeline || "193 binary symptom features → 3D manifold")}</strong>` +
      `${esc(mInfo?.strength || "")}` +
      `<div class="tsne-feature-pills">` +
        `<span class="tsne-feature-pill">193 binary symptoms</span>` +
        `<span class="tsne-feature-pill">L2 normalized</span>` +
        `<span class="tsne-feature-pill">${esc(PROJ_LABELS[tsneState.proj]?.title || "3D t-SNE")}</span>` +
        `<span class="tsne-feature-pill">DBSCAN &amp; HDBSCAN</span>` +
      `</div>`;
  }
}

function updateTsneMetaBadge() {
  const el = $("#tsneMetaBadge");
  if (!el) return;
  const mInfo = data.dm_summary?.manifolds?.[tsneState.mode]?.[tsneState.proj];
  const pTitle = PROJ_LABELS[tsneState.proj]?.title || "3D t-SNE";
  if (tsneState.mode === "cities") {
    const extra = tsneState.proj === "pca"
      ? `${mInfo?.variance_3d_pct ?? 87.9}% variance · Tier sil ${mInfo?.sil_tier ?? "0.59"}`
      : (tsneState.proj === "umap"
          ? `n_neighbors=8 · Tier sil ${mInfo?.sil_tier ?? "0.46"}`
          : `Perplexity 6 · KL ${mInfo?.kl_divergence ?? "0.30"} · Tier sil ${mInfo?.sil_tier ?? "0.31"}`);
    el.textContent = `38 cities · 11 features → ${pTitle} (${extra})`;
  } else {
    const extra = tsneState.proj === "pca"
      ? `3D var ${mInfo?.variance_3d_pct ?? 15.1}% (linear baseline)`
      : (tsneState.proj === "umap"
          ? `Cosine UMAP · HDBSCAN 3D sil ${mInfo?.sil_hdbscan ?? "0.38"}`
          : `PCA(30) → t-SNE · KL ${mInfo?.kl_divergence ?? "0.91"}`);
    el.textContent = `${fmt(tsneState.points.length)} conditions · 193 symptoms → ${pTitle} (${extra})`;
  }
}

function populateTsneSearchList() {
  const dl = $("#tsneSuggestions");
  if (!dl) return;
  const sorted = [...tsneState.points].sort((a, b) => a.label.localeCompare(b.label));
  dl.innerHTML = sorted.map(p => `<option value="${esc(p.label)}"></option>`).join("");
  const inp = $("#tsneSearch");
  if (inp) {
    inp.value = "";
    inp.placeholder = tsneState.mode === "cities" ? "Find city (e.g. Quetta)…" : "Find condition (e.g. asthma)…";
  }
}

function setTsneMode(mode) {
  tsneState.mode = mode;
  tsneState.isolatedGroup = null;
  tsneState.hoveredId = null;

  $$("[data-tsne-mode]").forEach(b => {
    const on = b.dataset.tsneMode === mode;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });

  const opts = getTsneColorOptions(mode);
  const sel = $("#tsneColorBy");
  if (sel) {
    sel.innerHTML = opts.map(o => `<option value="${o.value}">${esc(o.label)}</option>`).join("");
    tsneState.colorBy = opts[0].value;
    sel.value = tsneState.colorBy;
  }

  tsneState.points = buildTsneDataset(mode);
  applyTsneColors();
  updateTsneMetaBadge();
  populateTsneSearchList();
  paintTsneLegend();

  // Pick a compelling default focal point
  const defaultTarget = mode === "cities"
    ? (tsneState.points.find(p => p.id === "lahore") || tsneState.points[0])
    : (tsneState.points.find(p => p.searchKey === "asthma") || tsneState.points[0]);
  selectTsnePoint(defaultTarget?.id || null, false);
  requestTsneDraw();
}

function refreshTsneForRegion() {
  if (!tsneState.initialized) return;
  if (tsneState.mode === "cities") {
    tsneState.isolatedGroup = (activeRegion !== "All" && tsneState.colorBy === "province") ? activeRegion : null;
    paintTsneLegend();
  }
  requestTsneDraw();
}

function project3D(x, y, z, w, h, rotY, rotX, zoom) {
  const cy = Math.cos(rotY), sy = Math.sin(rotY);
  const cx = Math.cos(rotX), sx = Math.sin(rotX);
  // Yaw around Y
  const x1 = x * cy - z * sy;
  const z1 = x * sy + z * cy;
  // Pitch around X
  const y2 = y * cx - z1 * sx;
  const z2 = y * sx + z1 * cx;

  const camDist = 3.55 / zoom;
  const denom = Math.max(0.45, camDist - z2);
  const focal = Math.min(w, h) * 0.92;
  const scale = focal / denom;
  return {
    sx: w * 0.5 + x1 * scale,
    sy: h * 0.5 - y2 * scale,
    depth: z2,
    scale
  };
}

function drawTsneFrame() {
  const canvas = $("#tsneCanvas");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.round(rect.width * dpr);
  const ch = Math.round(rect.height * dpr);
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = rect.width;
  const h = rect.height;
  ctx.clearRect(0, 0, w, h);

  const { rotY, rotX, zoom, points, isolatedGroup, selectedId, hoveredId, mode } = tsneState;

  // 1. Subtle 3D bounding wireframe cube [-1.06, 1.06]
  const B = 1.06;
  const corners = [
    [-B,-B,-B], [B,-B,-B], [B,B,-B], [-B,B,-B],
    [-B,-B,B],  [B,-B,B],  [B,B,B],  [-B,B,B]
  ].map(([x, y, z]) => project3D(x, y, z, w, h, rotY, rotX, zoom));
  const cubeEdges = [
    [0,1],[1,2],[2,3],[3,0],
    [4,5],[5,6],[6,7],[7,4],
    [0,4],[1,5],[2,6],[3,7]
  ];
  ctx.lineWidth = 1;
  for (const [a, b] of cubeEdges) {
    const p1 = corners[a], p2 = corners[b];
    const avgDepth = (p1.depth + p2.depth) * 0.5;
    const alpha = 0.08 + Math.max(0, (avgDepth + 1.4) / 2.8) * 0.14;
    ctx.strokeStyle = `rgba(125,211,252,${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
  }

  // 2. Orthogonal 3D axes through origin (dynamically labeled for t-SNE / UMAP / PCA)
  const origin = project3D(0, 0, 0, w, h, rotY, rotX, zoom);
  const axNames = PROJ_LABELS[tsneState.proj]?.axes || ["t-SNE 1", "t-SNE 2", "t-SNE 3"];
  const axes = [
    { vec: [1.18, 0, 0], label: axNames[0], color: "rgba(56,189,248,0.68)" },
    { vec: [0, 1.18, 0], label: axNames[1], color: "rgba(52,211,153,0.68)" },
    { vec: [0, 0, 1.18], label: axNames[2], color: "rgba(251,191,36,0.68)" }
  ];
  ctx.font = "600 10px 'Google Sans Flex', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const ax of axes) {
    const neg = project3D(-ax.vec[0] * 0.85, -ax.vec[1] * 0.85, -ax.vec[2] * 0.85, w, h, rotY, rotX, zoom);
    const pos = project3D(ax.vec[0], ax.vec[1], ax.vec[2], w, h, rotY, rotX, zoom);
    ctx.strokeStyle = ax.color;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(neg.sx, neg.sy);
    ctx.lineTo(pos.sx, pos.sy);
    ctx.stroke();
    ctx.fillStyle = ax.color;
    ctx.fillText(ax.label, pos.sx, pos.sy - 8);
  }
  // Subtle origin crosshair dot
  ctx.fillStyle = "rgba(226,232,240,0.45)";
  ctx.beginPath();
  ctx.arc(origin.sx, origin.sy, 2, 0, Math.PI * 2);
  ctx.fill();

  // 3. Project all points
  const nbrSet = new Set(tsneState.neighbors.map(n => n.point.id));
  const projected = new Array(points.length);
  const projById = new Map();
  const regionActive = mode === "cities" && activeRegion !== "All";

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const pr = project3D(p.x, p.y, p.z, w, h, rotY, rotX, zoom);
    const depthNorm = Math.max(0, Math.min(1, (pr.depth + 1.35) / 2.7));
    const r = p.baseRadius * (0.68 + depthNorm * 0.62) * Math.min(1.35, Math.sqrt(zoom));
    const matchesGroup = !isolatedGroup || p.groupKey === isolatedGroup;
    const matchesRegion = !regionActive || p.province === activeRegion;
    const item = { p, sx: pr.sx, sy: pr.sy, depth: pr.depth, depthNorm, r, active: matchesGroup && matchesRegion };
    projected[i] = item;
    projById.set(p.id, item);
  }

  // Painter's algorithm: far -> near
  projected.sort((a, b) => a.depth - b.depth);
  tsneState.projected = projected;

  // 4. Draw 3D k-NN neighbor links for selected point
  const selProj = selectedId ? projById.get(selectedId) : null;
  if (selProj && tsneState.neighbors.length) {
    ctx.save();
    for (const { point: n } of tsneState.neighbors) {
      const np = projById.get(n.id);
      if (!np) continue;
      // Outer glow
      ctx.strokeStyle = "rgba(56,189,248,0.22)";
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(selProj.sx, selProj.sy);
      ctx.lineTo(np.sx, np.sy);
      ctx.stroke();
      // Crisp inner vector
      ctx.strokeStyle = "rgba(125,211,252,0.88)";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(selProj.sx, selProj.sy);
      ctx.lineTo(np.sx, np.sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Draw points (back to front)
  for (let i = 0; i < projected.length; i++) {
    const item = projected[i];
    const { p, sx, sy, depthNorm, r, active } = item;
    const isSel = p.id === selectedId;
    const isHov = p.id === hoveredId;
    const isNbr = nbrSet.has(p.id);

    const alpha = (isSel || isHov || isNbr)
      ? 1
      : (active ? (0.38 + depthNorm * 0.62) : 0.10);

    // Glow halo for Hubs, Selected, Hovered, or Neighbors
    if (isSel || isHov || isNbr || (mode === "cities" && p.isHub && active)) {
      const haloR = r * (isSel ? 2.8 : (isHov ? 2.4 : 2.0));
      const grad = ctx.createRadialGradient(sx, sy, r * 0.25, sx, sy, haloR);
      grad.addColorStop(0, isSel ? "rgba(255,255,255,0.72)" : (isNbr ? "rgba(125,211,252,0.55)" : "rgba(56,189,248,0.45)"));
      grad.addColorStop(1, "rgba(56,189,248,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(sx, sy, isSel ? r * 1.45 : (isHov ? r * 1.3 : r), 0, Math.PI * 2);
    ctx.fill();

    // Subtle specular dot for 3D sphere depth
    if (r >= 3.2 && alpha > 0.35) {
      ctx.fillStyle = "rgba(255,255,255,0.48)";
      ctx.beginPath();
      ctx.arc(sx - r * 0.28, sy - r * 0.28, Math.max(0.8, r * 0.26), 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp selection / neighbor rings
    if (isSel || isHov) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = isSel ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.arc(sx, sy, (isSel ? r * 1.45 : r * 1.3) + 2.5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (isNbr) {
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = "#7DD3FC";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, r + 2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // 6. Optional 3D Labels (Cities or Disease Cluster Centroids + Selected Label)
  if (tsneState.showLabels) {
    const placed = [];
    const canPlace = (lx, ly, lw, lh) => {
      for (const b of placed) {
        if (Math.abs(lx - b.x) < (lw + b.w) * 0.52 && Math.abs(ly - b.y) < (lh + b.h) * 0.65) return false;
      }
      placed.push({ x: lx, y: ly, w: lw, h: lh });
      return true;
    };

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (mode === "cities") {
      // Label Hubs, Selected, Neighbors, and prominent cities front-to-back
      const labelQueue = [...projected].reverse().sort((a, b) => {
        const pa = (a.p.id === selectedId ? 3 : 0) + (nbrSet.has(a.p.id) ? 2 : 0) + (a.p.isHub ? 2 : 0) + a.p.docs / 20000;
        const pb = (b.p.id === selectedId ? 3 : 0) + (nbrSet.has(b.p.id) ? 2 : 0) + (b.p.isHub ? 2 : 0) + b.p.docs / 20000;
        return pb - pa;
      });
      for (const item of labelQueue) {
        if (!item.active && item.p.id !== selectedId && !nbrSet.has(item.p.id)) continue;
        const isBig = item.p.isHub || item.p.id === selectedId;
        ctx.font = isBig ? "700 11px 'Google Sans Flex', system-ui, sans-serif" : "600 10px 'Google Sans Flex', system-ui, sans-serif";
        const tw = ctx.measureText(item.p.label).width + 8;
        const ly = item.sy - item.r - 10;
        if (!canPlace(item.sx, ly, tw, 15)) continue;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = "rgba(7,13,33,0.9)";
        ctx.strokeText(item.p.label, item.sx, ly);
        ctx.fillStyle = item.p.id === selectedId ? "#FFFFFF" : (item.p.isHub ? "#E0F2FE" : "#CBD5E1");
        ctx.fillText(item.p.label, item.sx, ly);
      }
    } else {
      // Compute 3D centroids per group (when categorical) and draw clean centroid labels
      if (tsneState.colorBy === "cluster" || tsneState.colorBy === "category") {
        const acc = new Map();
        for (const p of points) {
          if (isolatedGroup && p.groupKey !== isolatedGroup) continue;
          if (p.groupKey === "Other / Unmapped") continue;
          let g = acc.get(p.groupKey);
          if (!g) acc.set(p.groupKey, g = { x: 0, y: 0, z: 0, n: 0, color: p.color });
          g.x += p.x; g.y += p.y; g.z += p.z; g.n++;
        }
        const centroids = [...acc.entries()].map(([name, g]) => {
          const pr = project3D(g.x / g.n, g.y / g.n, g.z / g.n, w, h, rotY, rotX, zoom);
          return { name: name.replace(/\s*\(.*?\)/g, ""), ...pr, color: g.color, n: g.n };
        }).sort((a, b) => b.depth - a.depth);

        ctx.font = "700 10px 'Google Sans Flex', system-ui, sans-serif";
        for (const c of centroids) {
          const tw = ctx.measureText(c.name).width + 12;
          if (!canPlace(c.sx, c.sy, tw, 17)) continue;
          ctx.fillStyle = "rgba(8,14,34,0.72)";
          ctx.strokeStyle = c.color;
          ctx.lineWidth = 1;
          const rx = c.sx - tw / 2, ry = c.sy - 9;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(rx, ry, tw, 18, 9);
          else ctx.rect(rx, ry, tw, 18);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#F8FAFC";
          ctx.fillText(c.name, c.sx, c.sy);
        }
      }
    }
  }

  // Always show crisp tag for the currently selected point in Diseases mode
  if (selProj && mode === "diseases") {
    ctx.font = "700 11px 'Google Sans Flex', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const text = selProj.p.label.length > 32 ? selProj.p.label.slice(0, 30) + "…" : selProj.p.label;
    const tw = ctx.measureText(text).width + 14;
    const lx = Math.max(tw / 2 + 8, Math.min(w - tw / 2 - 8, selProj.sx));
    const ly = Math.max(46, selProj.sy - selProj.r - 18);
    ctx.fillStyle = "rgba(0,122,255,0.92)";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(lx - tw / 2, ly - 10, tw, 20, 10);
    else ctx.rect(lx - tw / 2, ly - 10, tw, 20);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(text, lx, ly);
  }
}

function requestTsneDraw() {
  tsneState.needsDraw = true;
}

function tickTsne() {
  tsneState.rafId = requestAnimationFrame(tickTsne);
  if (document.hidden || !tsneState.inViewport) return;

  let changed = tsneState.needsDraw;

  if (!tsneState.dragging) {
    // Apply smooth momentum or gentle auto-orbit
    if (Math.abs(tsneState.velY) > 0.0002 || Math.abs(tsneState.velX) > 0.0002) {
      tsneState.targetRotY += tsneState.velY;
      tsneState.targetRotX = Math.max(-1.38, Math.min(1.38, tsneState.targetRotX + tsneState.velX));
      tsneState.velY *= 0.90;
      tsneState.velX *= 0.90;
      changed = true;
    } else if (tsneState.autoRotate && motionOn() && !tsneState.hoveredId) {
      tsneState.targetRotY += 0.0028;
      changed = true;
    }
  }

  // Smooth 3D coordinate morphing when switching t-SNE <-> UMAP <-> PCA
  let morphing = false;
  for (let i = 0; i < tsneState.points.length; i++) {
    const p = tsneState.points[i];
    const mx = p.tx - p.x, my = p.ty - p.y, mz = p.tz - p.z;
    if (Math.abs(mx) > 0.0008 || Math.abs(my) > 0.0008 || Math.abs(mz) > 0.0008) {
      p.x += mx * 0.16;
      p.y += my * 0.16;
      p.z += mz * 0.16;
      morphing = true;
    } else if (p.x !== p.tx || p.y !== p.ty || p.z !== p.tz) {
      p.x = p.tx; p.y = p.ty; p.z = p.tz;
      morphing = true;
    }
  }
  if (morphing) changed = true;

  // Smooth camera interpolation
  const dy = tsneState.targetRotY - tsneState.rotY;
  const dx = tsneState.targetRotX - tsneState.rotX;
  const dz = tsneState.targetZoom - tsneState.zoom;
  if (Math.abs(dy) > 0.0003 || Math.abs(dx) > 0.0003 || Math.abs(dz) > 0.0005) {
    tsneState.rotY += dy * 0.16;
    tsneState.rotX += dx * 0.16;
    tsneState.zoom += dz * 0.18;
    changed = true;
  }

  if (changed) {
    tsneState.needsDraw = false;
    drawTsneFrame();
  }
}

function hitTestTsne(clientX, clientY) {
  const canvas = $("#tsneCanvas");
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  let best = null;
  let bestDist = 18;
  // Iterate near -> far so front points win
  for (let i = tsneState.projected.length - 1; i >= 0; i--) {
    const item = tsneState.projected[i];
    if (!item.active && item.p.id !== tsneState.selectedId) continue;
    const d = Math.hypot(mx - item.sx, my - item.sy);
    const tol = Math.max(10, item.r + 6);
    if (d < tol && d < bestDist) {
      bestDist = d;
      best = item;
    }
  }
  return best;
}

function showTsneTooltip(item, clientX, clientY) {
  const tip = $("#tsneTooltip");
  const stage = $("#tsneStage");
  if (!tip || !stage) return;
  if (!item) {
    tip.style.display = "none";
    return;
  }
  const p = item.p;
  const pTitle = PROJ_LABELS[tsneState.proj]?.title || "3D t-SNE";
  if (tsneState.mode === "cities") {
    tip.innerHTML =
      `<strong>${esc(p.label)}</strong>` +
      `<span class="tt-tag"><i class="tt-dot" style="background:${p.color}"></i>${esc(p.province)} · ${esc(p.groupLabel)}</span>` +
      `<div class="tt-sub">${fmt(p.docs)} doctors · ${fmt(p.specialties)} specialties · ${fmt(p.gaps)} ${p.gaps === 1 ? "gap" : "gaps"}<br>Median PKR ${fmt(p.medianFee)} · ${fmt(p.osmFacilities)} OSM facilities</div>` +
      `<div class="tt-coords">${pTitle}: (${p.rx.toFixed(2)}, ${p.ry.toFixed(2)}, ${p.rz.toFixed(2)})</div>`;
  } else {
    tip.innerHTML =
      `<strong style="text-transform:capitalize">${esc(p.label)}</strong>` +
      `<span class="tt-tag"><i class="tt-dot" style="background:${p.color}"></i>${esc(p.groupLabel)}</span>` +
      `<div class="tt-sub">${fmt(p.symCount)} symptoms: ${esc(p.symptoms.slice(0, 4).join(", "))}</div>` +
      `<div class="tt-coords">${pTitle}: (${p.rx.toFixed(2)}, ${p.ry.toFixed(2)}, ${p.rz.toFixed(2)})</div>`;
  }
  const rect = stage.getBoundingClientRect();
  tip.style.display = "block";
  const left = Math.min(rect.width - 265, Math.max(10, clientX - rect.left + 14));
  const top = Math.max(46, Math.min(rect.height - 115, clientY - rect.top - 26));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function jumpToTsneSection() {
  if (activeView !== "overview") setView("overview");
  const sec = $("#tsneSection");
  if (sec) {
    sec.scrollIntoView({ behavior: motionOn() ? "smooth" : "instant", block: "start" });
    const panel = $(".tsne-stage-panel");
    if (panel) {
      panel.classList.add("pulse-focus");
      setTimeout(() => panel.classList.remove("pulse-focus"), 1100);
    }
  }
}

function initTsne3D() {
  const canvas = $("#tsneCanvas");
  const stage = $("#tsneStage");
  if (!canvas || !stage || tsneState.initialized) return;
  tsneState.initialized = true;

  // Navigation jump hooks
  ["#navTsne", "#jumpToTsneBtn", "#mobileTsne"].forEach(sel => {
    const el = $(sel);
    if (el) el.onclick = jumpToTsneSection;
  });

  // Dataset mode switch
  $$("[data-tsne-mode]").forEach(btn => {
    btn.onclick = () => setTsneMode(btn.dataset.tsneMode);
  });

  // 3D Projection switch (t-SNE / UMAP / PCA)
  $$("[data-tsne-proj]").forEach(btn => {
    btn.onclick = () => setTsneProjection(btn.dataset.tsneProj);
  });

  // Color-by dropdown
  $("#tsneColorBy")?.addEventListener("change", e => {
    tsneState.colorBy = e.target.value;
    tsneState.isolatedGroup = null;
    applyTsneColors();
    paintTsneLegend();
    paintTsneInspector(tsneState.points.find(p => p.id === tsneState.selectedId) || null);
    requestTsneDraw();
  });

  // Clear group filter
  const clearIso = () => {
    tsneState.isolatedGroup = null;
    paintTsneLegend();
    requestTsneDraw();
  };
  $("#tsneClearGroup")?.addEventListener("click", clearIso);
  $("#tsneActiveFilter")?.addEventListener("click", clearIso);

  // Search box (live exact or prefix match)
  const searchInp = $("#tsneSearch");
  if (searchInp) {
    const runSearch = () => {
      const q = norm(searchInp.value);
      if (!q) return;
      const hit = tsneState.points.find(p => p.searchKey === q) || tsneState.points.find(p => p.searchKey.includes(q));
      if (hit) selectTsnePoint(hit.id, true);
    };
    searchInp.addEventListener("change", runSearch);
    searchInp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } });
  }

  // Camera HUD controls
  $("#tsneAutoRotate")?.addEventListener("click", e => {
    tsneState.autoRotate = !tsneState.autoRotate;
    e.currentTarget.classList.toggle("active", tsneState.autoRotate);
    requestTsneDraw();
  });
  $("#tsneToggleLabels")?.addEventListener("click", e => {
    tsneState.showLabels = !tsneState.showLabels;
    e.currentTarget.classList.toggle("active", tsneState.showLabels);
    requestTsneDraw();
  });
  $("#tsneZoomIn")?.addEventListener("click", () => {
    tsneState.targetZoom = Math.min(3.2, tsneState.targetZoom * 1.24);
    requestTsneDraw();
  });
  $("#tsneZoomOut")?.addEventListener("click", () => {
    tsneState.targetZoom = Math.max(0.55, tsneState.targetZoom / 1.24);
    requestTsneDraw();
  });

  $$("[data-tsne-preset]").forEach(btn => {
    btn.onclick = () => {
      const preset = btn.dataset.tsnePreset;
      tsneState.velX = 0; tsneState.velY = 0;
      if (preset === "xy") {
        tsneState.targetRotY = 0; tsneState.targetRotX = 0; tsneState.autoRotate = false;
      } else if (preset === "xz") {
        tsneState.targetRotY = 0; tsneState.targetRotX = Math.PI / 2 - 0.02; tsneState.autoRotate = false;
      } else if (preset === "iso") {
        tsneState.targetRotY = 0.62; tsneState.targetRotX = 0.36; tsneState.targetZoom = 1.08;
      } else if (preset === "reset") {
        tsneState.targetRotY = 0.62; tsneState.targetRotX = 0.36; tsneState.targetZoom = 1.08;
        tsneState.isolatedGroup = null;
        tsneState.autoRotate = true;
        paintTsneLegend();
      }
      $("#tsneAutoRotate")?.classList.toggle("active", tsneState.autoRotate);
      requestTsneDraw();
    };
  });

  // Pointer orbit & click picking
  canvas.addEventListener("pointerdown", e => {
    tsneState.dragging = true;
    tsneState.dragMoved = false;
    tsneState.lastX = e.clientX;
    tsneState.lastY = e.clientY;
    tsneState.velX = 0;
    tsneState.velY = 0;
    canvas.classList.add("dragging");
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener("pointermove", e => {
    if (tsneState.dragging) {
      const dx = e.clientX - tsneState.lastX;
      const dy = e.clientY - tsneState.lastY;
      if (Math.hypot(dx, dy) > 2) tsneState.dragMoved = true;
      tsneState.lastX = e.clientX;
      tsneState.lastY = e.clientY;
      tsneState.targetRotY += dx * 0.0085;
      tsneState.targetRotX = Math.max(-1.38, Math.min(1.38, tsneState.targetRotX + dy * 0.0085));
      tsneState.velY = dx * 0.0038;
      tsneState.velX = dy * 0.0038;
      showTsneTooltip(null);
      requestTsneDraw();
    } else {
      const hit = hitTestTsne(e.clientX, e.clientY);
      const nextId = hit ? hit.p.id : null;
      if (nextId !== tsneState.hoveredId) {
        tsneState.hoveredId = nextId;
        canvas.style.cursor = hit ? "pointer" : "grab";
        requestTsneDraw();
      }
      showTsneTooltip(hit, e.clientX, e.clientY);
    }
  });

  const endDrag = e => {
    if (!tsneState.dragging) return;
    tsneState.dragging = false;
    canvas.classList.remove("dragging");
    if (!tsneState.dragMoved) {
      const hit = hitTestTsne(e.clientX, e.clientY);
      if (hit) selectTsnePoint(hit.p.id, false);
    }
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", () => { tsneState.dragging = false; canvas.classList.remove("dragging"); });
  canvas.addEventListener("pointerleave", () => {
    if (!tsneState.dragging) {
      tsneState.hoveredId = null;
      showTsneTooltip(null);
      requestTsneDraw();
    }
  });

  // Mouse wheel zoom over 3D viewport
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    tsneState.targetZoom = Math.max(0.55, Math.min(3.2, tsneState.targetZoom * factor));
    requestTsneDraw();
  }, { passive: false });

  // Pause rendering when scrolled off-screen
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(entries => {
      tsneState.inViewport = entries[0]?.isIntersecting ?? true;
      if (tsneState.inViewport) requestTsneDraw();
    }, { threshold: 0.02 }).observe(stage);
  }
  window.addEventListener("resize", () => requestTsneDraw());

  setTsneMode("diseases");
  tickTsne();
}

/* ============================================================================
 * SECTION 07: DATA MINING LAB (CLUSTERING BENCHMARK & APRIORI vs. FP-GROWTH)
 * ============================================================================ */
let dmClusterMode = "diseases";

function jumpToMiningSection() {
  if (activeView !== "overview") setView("overview");
  const sec = $("#miningSection");
  if (sec) sec.scrollIntoView({ behavior: motionOn() ? "smooth" : "instant", block: "start" });
}

function paintDmClusterTable() {
  const tbody = $("#dmClusterBody");
  const outStrip = $("#dmOutlierStrip");
  const summary = data?.dm_summary;
  if (!tbody || !summary) return;

  $$("[data-dm-cluster-mode]").forEach(b => {
    const on = b.dataset.dmClusterMode === dmClusterMode;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });

  const rows = summary.clustering?.[dmClusterMode] || [];
  const bestSil = Math.max(...rows.map(r => r.silhouette_manifold ?? -99));
  const bestDbi = Math.min(...rows.filter(r => r.davies_bouldin != null).map(r => r.davies_bouldin));
  const bestCh = Math.max(...rows.map(r => r.calinski_harabasz ?? -99));

  tbody.innerHTML = rows.map(r => {
    const silCls = r.silhouette_manifold === bestSil ? "dm-metric-best" : "";
    const dbiCls = r.davies_bouldin === bestDbi ? "dm-metric-best" : "";
    const chCls = r.calinski_harabasz === bestCh ? "dm-metric-best" : "";
    const noiseHtml = r.noise_count > 0
      ? `<span class="dm-noise-pill">${fmt(r.noise_count)} (${r.noise_pct}%)</span>`
      : `<span class="dm-noise-zero">0 (0%)</span>`;
    return `<tr>` +
      `<td><span class="dm-algo-name">${esc(r.name)}</span><span class="dm-algo-params">${esc(r.params)}</span></td>` +
      `<td><span class="dm-paradigm-pill">${esc(r.paradigm)}</span></td>` +
      `<td class="num"><b>${fmt(r.clusters)}</b></td>` +
      `<td class="num">${noiseHtml}</td>` +
      `<td class="num ${silCls}">${r.silhouette_manifold != null ? r.silhouette_manifold.toFixed(3) : "—"}</td>` +
      `<td class="num ${dbiCls}">${r.davies_bouldin != null ? r.davies_bouldin.toFixed(3) : "—"}</td>` +
      `<td class="num ${chCls}">${r.calinski_harabasz != null ? fmt(r.calinski_harabasz) : "—"}</td>` +
      `<td><button class="dm-view-btn" data-view-3d-mode="${esc(dmClusterMode)}" data-view-3d-color="${esc(r.color_key)}" data-view-3d-algo="${esc(r.id)}">View in 3D ↑</button></td>` +
      `</tr>`;
  }).join("");

  $$(".dm-view-btn", tbody).forEach(btn => {
    btn.onclick = () => {
      const m = btn.dataset.view3dMode;
      const col = btn.dataset.view3dColor;
      const algo = btn.dataset.view3dAlgo;
      if (tsneState.mode !== m) setTsneMode(m);
      if (algo === "hdbscan" || algo === "dbscan") setTsneProjection("umap");
      const sel = $("#tsneColorBy");
      if (sel) {
        sel.value = col;
        tsneState.colorBy = col;
        tsneState.isolatedGroup = null;
        applyTsneColors();
        paintTsneLegend();
        paintTsneInspector(tsneState.points.find(p => p.id === tsneState.selectedId) || null);
        requestTsneDraw();
      }
      jumpToTsneSection();
    };
  });

  // Highlight detected DBSCAN/HDBSCAN outliers
  if (outStrip) {
    if (dmClusterMode === "cities") {
      const outs = summary.outliers?.cities || [];
      outStrip.innerHTML =
        `<strong>DBSCAN / HDBSCAN Detected City Outliers (${outs.length}):</strong> ` +
        `<span>Mega-hubs &amp; unique profiles separated from Pakistan's dense regional cluster —</span> ` +
        outs.map(o => `<button class="dm-outlier-chip" data-out-city="${esc(o.city)}">${esc(o.city_display)} (${fmt(o.doctors)} docs)</button>`).join("");
      $$(".dm-outlier-chip", outStrip).forEach(b => {
        b.onclick = () => {
          if (tsneState.mode !== "cities") setTsneMode("cities");
          setTsneProjection("umap");
          tsneState.colorBy = "dbscan";
          if ($("#tsneColorBy")) $("#tsneColorBy").value = "dbscan";
          applyTsneColors(); paintTsneLegend();
          selectTsnePoint(b.dataset.outCity, true);
          jumpToTsneSection();
        };
      });
    } else {
      const outs = summary.outliers?.diseases || [];
      outStrip.innerHTML =
        `<strong>Sample HDBSCAN Outlier Conditions (rare multi-system profiles):</strong> ` +
        outs.map(o => `<button class="dm-outlier-chip" data-out-dis="${esc(o.disease)}">${esc(o.disease)} (${o.symptom_count} sym)</button>`).join("");
      $$(".dm-outlier-chip", outStrip).forEach(b => {
        b.onclick = () => {
          if (tsneState.mode !== "diseases") setTsneMode("diseases");
          setTsneProjection("umap");
          tsneState.colorBy = "hdbscan";
          if ($("#tsneColorBy")) $("#tsneColorBy").value = "hdbscan";
          applyTsneColors(); paintTsneLegend();
          const hit = tsneState.points.find(p => p.searchKey === norm(b.dataset.outDis));
          if (hit) selectTsnePoint(hit.id, true);
          jumpToTsneSection();
        };
      });
    }
  }
}

function paintDmAssocBench() {
  const host = $("#dmAssocBench");
  const rows = data?.dm_summary?.association?.benchmark || [];
  if (!host || !rows.length) return;
  const maxMs = Math.max(...rows.flatMap(r => [r.apriori_ms, r.fpgrowth_ms]), 1);
  // Display 5 representative thresholds (1.0%, 1.5%, 2.0%, 3.0%, 5.0%)
  const pick = rows.filter(r => [1.0, 1.5, 2.0, 3.0, 5.0].includes(r.min_support_pct));
  host.innerHTML = pick.map(r => {
    const wAp = Math.max(4, (r.apriori_ms / maxMs) * 100);
    const wFp = Math.max(4, (r.fpgrowth_ms / maxMs) * 100);
    const winner = r.fpgrowth_ms <= r.apriori_ms ? `FP-Growth ${r.speedup.toFixed(2)}× faster` : `Tiny candidate set`;
    return `<div class="dm-bench-row">` +
      `<div class="dm-bench-head"><strong>min_support = ${r.min_support_pct.toFixed(1)}%</strong><span>${fmt(r.itemsets)} itemsets · ${fmt(r.rules_lift_1_5)} rules · ${winner}</span></div>` +
      `<div class="dm-bench-bars">` +
        `<div class="dm-bar-line"><span>Apriori</span><div class="dm-bar-track"><span class="dm-bar-fill apriori" style="width:${wAp.toFixed(1)}%"></span></div><span class="dm-bar-ms">${r.apriori_ms.toFixed(1)}ms</span></div>` +
        `<div class="dm-bar-line"><span>FP-Growth</span><div class="dm-bar-track"><span class="dm-bar-fill fpgrowth" style="width:${wFp.toFixed(1)}%"></span></div><span class="dm-bar-ms">${r.fpgrowth_ms.toFixed(1)}ms</span></div>` +
      `</div></div>`;
  }).join("");
}

function paintDmRules() {
  const tbody = $("#dmRulesBody");
  const rules = data?.dm_summary?.association?.top_rules || [];
  if (!tbody || !rules.length) return;
  const minLift = Number($("#dmMinLift")?.value || 3.0);
  const q = norm($("#dmRuleSearch")?.value || "");

  const filtered = rules.filter(r => {
    if (r.lift < minLift) return false;
    if (q && !norm(r.antecedents).includes(q) && !norm(r.consequents).includes(q) && !norm(r.specialist).includes(q)) return false;
    return true;
  }).slice(0, 24);

  tbody.innerHTML = filtered.map(r => {
    const gapTxt = r.missing_cities > 0 ? `${r.specialist} · missing in ${r.missing_cities}` : r.specialist;
    return `<tr>` +
      `<td><div class="dm-rule-expr">${esc(r.antecedents)}<span class="dm-rule-arrow">→</span>${esc(r.consequents)}</div></td>` +
      `<td class="num">${(r.support * 100).toFixed(1)}%</td>` +
      `<td class="num">${(r.confidence * 100).toFixed(0)}%</td>` +
      `<td class="num"><span class="dm-lift-badge">${r.lift.toFixed(2)}×</span></td>` +
      `<td class="num">${r.conviction.toFixed(2)}</td>` +
      `<td><button class="dm-spec-btn" data-dm-spec="${esc(r.specialist_slug)}">${esc(gapTxt)}</button></td>` +
      `</tr>`;
  }).join("") || `<tr><td colspan="6" style="text-align:center;padding:18px;color:var(--text-3)">No rules match that lift / symptom filter.</td></tr>`;

  $$(".dm-spec-btn", tbody).forEach(btn => {
    btn.onclick = () => {
      $("#doctorCity").value = "All";
      $("#doctorSpecialty").value = btn.dataset.dmSpec;
      setView("finder");
      paintDoctors();
    };
  });
}

function initDataMiningLab() {
  ["#navMining", "#jumpToMiningBtn"].forEach(sel => {
    const el = $(sel);
    if (el) el.onclick = jumpToMiningSection;
  });
  $$("[data-dm-cluster-mode]").forEach(btn => {
    btn.onclick = () => {
      dmClusterMode = btn.dataset.dmClusterMode;
      paintDmClusterTable();
    };
  });
  $("#dmMinLift")?.addEventListener("change", paintDmRules);
  $("#dmRuleSearch")?.addEventListener("input", paintDmRules);

  paintDmClusterTable();
  paintDmAssocBench();
  paintDmRules();
}

async function start() {
  initTheme();
  try {
    const isLocal = location.hostname === "127.0.0.1" || location.hostname === "localhost";
    let response = await fetch(isLocal ? "/api/data" : "./data.json");
    if (!response.ok) response = await fetch(isLocal ? "./data.json" : "/api/data");
    if (!response.ok) throw new Error("Could not load dashboard data");
    data = await response.json();
  } catch (e) {
    $(".main-area").innerHTML = `<div class="empty-state"><h3>Dashboard data could not be loaded.</h3><p>Run <code>python app.py</code> locally or deploy the <code>dashboard/</code> folder with <code>data.json</code>.</p></div>`;
    return;
  }
  try {
    buildSpecialtyMedians();
    fillFilters();
    paintOverview();
    initTsne3D();
    initDataMiningLab();
    paintDoctors();
    initScrollReveal();
  } catch (err) {
    console.error("[SymptoMap] Render error:", err);
  }
}
start();
