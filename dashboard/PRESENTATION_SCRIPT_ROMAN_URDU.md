# SymptoMap PK — Data Mining Presentation Script (Slides 1–10 + Live Demo)

**Speaker Order:** Hasan (Slides 1–3) → Abdullah (Slides 4–7) → Saad (Slides 8–10 + Live Dashboard)  
**Total Time:** ~12 minutes (leaves room for Data Mining viva / Q&A)  
**Rule:** Har slide par sirf main baat aur key numbers bolo — pura table read mat karo.

---

## PART 1 — HASAN (Slides 1, 2, 3 · ~3 min)

### Slide 1 — Title & Data Mining Scope
> "Assalam-o-Alaikum everyone. Humara Data Mining course project hai **SymptoMap PK**. Hum ne public medical reference data aur Pakistan ke doctor availability data par **Association Rule Mining (Apriori & FP-Growth)**, **5 Unsupervised Clustering algorithms (Ward, K-Means, Louvain, DBSCAN, HDBSCAN)**, aur **3D Manifold Learning (PCA, t-SNE, UMAP)** apply kiye hain — taake dekha ja sake ke symptom patterns kaise cluster hote hain aur Pakistan mein kaun se specialists missing hain. Quick note: yeh diagnosis tool nahi, sirf public data mining analysis hai."

### Slide 2 — Data Sources & Feature Engineering
> "Hum ne 3 public data sources ko do clean high-dimensional feature matrices mein convert kiya:"
> - "**Pehla (Clinical Matrix — 1,248 × 193):** Wikidata, NHS aur MedlinePlus se **1,248 conditions** aur **193 canonicalized binary symptoms** — L2-normalize kiye, aur **126/193 symptoms** Chi-Square test par significant aaye (p < 0.05)."
> - "**Doosra (City Healthcare Matrix — 38 × 11):** **Oladoc (Dec 2026)** se 8,133 doctor profiles, **PBS 2023 Census**, **HOT OSM (Dec 2026)** mapped facilities, aur **BOS Punjab official govt beds** ko Z-score standardize kiya. Missing fees (6.9%) specialty median se impute hui aur 275 IQR fee outliers audit kiye."

### Slide 3 — 90.8% Supply Concentration in 7 Major Hubs
> "Pehla major finding yeh hai: **90.8% listed doctors sirf 7 bade hubs mein hain** — Karachi, Lahore, Islamabad, Rawalpindi, Faisalabad, Multan aur Peshawar. Baqi 31 shehar sirf **9.2%** share karte hain. Statistical check bhi confirm karta hai: doctors aur specialties ka Pearson **r = 0.827** hai. Ab main **Abdullah** ko hand over karta hoon."

---

## PART 2 — ABDULLAH (Slides 4, 5, 6, 7 · ~4.5 min)

### Slide 4 — 43.5× Gap Outside Hubs + PBS Census & Govt Beds
> "Thank you Hasan. Average dekhein to har major hub mein **5,558** listed doctors hain, jabke doosre 31 cities mein sirf **128** — yani **43.5× ka farq**."
> "Aur yeh population ki kami ki wajah se nahi: **Rahim Yar Khan (5.6M)** aur **Muzaffargarh (5.0M)** bade districts hain. Official **BOS Punjab govt hospital beds** bhi yehi gap prove karte hain: Lahore mein **123.5 beds/100k** hain, jabke Kasur mein **11.7** aur Muzaffargarh mein **13.0**."

### Slide 5 — 287 Missing Common Specialties
> "Government DHQ aur BHU hospitals basic care dete hain, lekin specialists regional cities mein tezi se gayab ho jaate hain. Humare data mein **29 cities mein 287 specialty gaps** aaye — **Cardiologist aur Neurologist 18 cities mein**, aur **Psychologist aur Gastroenterologist 17 cities mein** missing hain."

### Slide 6 — Association Rule Mining: Apriori vs. FP-Growth
> "Ab aate hain pehle core Data Mining technique par: **Association Rule Mining**. Hum ne **`mlxtend`** use karke **Apriori** aur **FP-Growth** dono ko same **1,248 × 193** symptom transaction matrix par benchmark kiya."
> - "Dono algorithms ne har support threshold par **100% identical frequent itemsets** produce kiye."
> - "Jab `min_support` 1.0% tak drop hua (**1,231 itemsets**), to **FP-Growth (47.2 ms)** ne **Apriori (53.9 ms)** ko beat kar diya — kyunke Apriori har level par candidates generate karta hai, jabke FP-Growth sirf 2 scans mein FP-tree compress karta hai."
> - "Top mined rules seedha Pakistan ke specialist gaps se connect hote hain: **Depression → Anxiety (Lift 8.36×, Conf 66%)** → Psychologist 17 cities mein missing; **GI symptoms (Lift 6.75×)** → Gastroenterologist 17 cities mein missing; **Chest pain → Shortness of breath (Lift 5.53×)** → Cardiologist 18 cities mein missing."

### Slide 7 — Unsupervised Clustering Benchmark (DBSCAN, HDBSCAN, Ward, K-Means, Louvain)
> "Doosra core Data Mining step hai **Unsupervised Clustering**. Hum ne 5 alag paradigms compare kiye — Partition (**K-Means**), Hierarchical (**Ward**), Graph (**Louvain**), aur Density-Based (**DBSCAN** & **HDBSCAN**):"
> - "**HDBSCAN** ne best manifold separation diya (**Silhouette 0.497**, **Davies-Bouldin 0.718**, **19 clusters**) aur automatically **18.3% rare atypical diseases** ko **Noise (-1)** flag kiya."
> - "DBSCAN ne fixed `eps=0.40` par **23 clusters** aur **6% noise** nikala — yeh textbook example hai ke jahan clusters ki density uneven ho wahan **HDBSCAN**, DBSCAN se behtar perform karta hai."
> - "Aur jab hum ne **DBSCAN/HDBSCAN 38 Pakistan cities** par lagaya (**Silhouette 0.486**), to us ne automatically **Karachi, Lahore, Islamabad** (mega-hubs) ko dense regional cluster se alag **Outliers (-1)** flag kar diya! Ab **Saad** 3D manifolds, solutions aur live dashboard dikhayega."

---

## PART 3 — SAAD (Slides 8, 9, 10 + Live Dashboard · ~4.5 min)

### Slide 8 — 3D Dimensionality Reduction: PCA vs. 3D t-SNE vs. 3D UMAP
> "Thanks Abdullah. Humare paas **193 symptom features** aur **11 city features** hain, jo 2D charts mein compress karna mushkil hai. Is liye hum ne 3 dimensionality reduction algorithms ko 3D mein compare kiya:"
> - "**3D PCA (Linear):** Sparse 193 binary symptoms par top 3 components sirf **15.1% variance** capture karte hain (clusters mix ho jaate hain) — jabke 11 correlated city features par 3D PCA **87.9% variance** capture karta hai! Yeh clearly dikhata hai ke linear PCA kab kaam karta hai aur kab non-linear methods zaroori hain."
> - "**3D t-SNE (Non-linear, Local):** Tight local neighborhoods preserve karta hai (`KL = 0.91` diseases, `0.30` cities) — kisi bhi condition ke 5 nearest clinical neighbors dekhne ke liye best hai."
> - "**3D UMAP (Non-linear, Local + Global):** Cosine 3D UMAP local aur global topology dono preserve karta hai aur **6.8× sharper 3D cluster separation** deta hai (`HDBSCAN 3D Silhouette 0.384`, Cities `0.456`)."

### Slide 9 — Global Solutions & Pakistan Scenario Simulator
> "Problem aur mining insights ke baad hum ne 3 proven government models dekhe: **India eSanjeevani** (500M+ teleconsultations), **Thailand CPIRD** (1.6× rural doctor retention), aur **Brazil Mais Médicos** (-35% shortage towns). Humare live simulator mein yeh teeno levers mil kar **266/287 (93%)** listed gaps target karte hain."

### Slide 10 — Verify → Pilot → Measure
> "Aakhir mein humara recommendation simple hai: data mining aur 3D clusters se priority districts shortlist karein → **Verify** on-ground → **Pilot** in 2–3 districts → **Measure** wait times and referral completion."

### Live Dashboard Demo (~2 min)
1. **Hero 100-Dot Waffle & Pakistan Map:** *"90.8% blue dots 7 hubs, 9.2% regional cities."*
2. **Jump to `◈ 3D t-SNE · UMAP` (Section 06):**
   - Drag to rotate the 3D manifold 360°; click **`3D UMAP`** and **`3D PCA`** buttons to show **live 3D morphing** across projections!
   - Change **Color** dropdown to **`HDBSCAN (19 + noise)`** to show variable-density clusters + flagged rare outlier conditions (`Noise -1`), then click any condition to inspect its **5 nearest 3D neighbors** and HDBSCAN membership probability.
   - Switch dataset tab to **`Pakistan Cities (38 · 11 features)`** + Color by **`DBSCAN`** to show Karachi, Lahore & Islamabad flagged as mega-hub outliers!
3. **Scroll to `❖ Data Mining Lab` (Section 07):**
   - Show the **5-Algorithm Clustering Evaluation Table** (HDBSCAN Silhouette `0.497`, DBI `0.718`) and click **`View in 3D ↑`** or an outlier chip.
   - Show the **Apriori vs. FP-Growth Benchmark** (`100% identical itemsets`, FP-Growth faster at 1.0% support) and filter the live **Association Rules Explorer** by Lift ≥ 5.0×.
4. **Quick glance at Section 05 Simulator & `Find a specialist`:** Flip Telemedicine + Rotating Specialists toggles (`50% → 85% → 93%`) and open the eSanjeevani-style Oladoc finder. *"Thank you — ready for questions!"*

---

## Quick Data Mining Viva Q&A (2 Lines Each)
- **"DBSCAN aur HDBSCAN mein kya farq hai aur yahan kaunsa behtar raha?"** → *"DBSCAN ek single global `eps` radius use karta hai, is liye uneven density wale medical clusters toot jaate hain (Sil 0.377). HDBSCAN hierarchical density tree build karta hai, `eps` ki zaroorat nahi hoti, aur **0.497 Silhouette / 0.718 DBI** ke saath variable-density clusters + 18.3% outliers cleanly detect karta hai."*
- **"t-SNE ke saath UMAP kyun add kiya?"** → *"t-SNE sirf local neighborhoods preserve karta hai aur global inter-cluster distance distort kar deta hai. UMAP Riemannian manifold approximation se local aur global structure dono preserve karta hai — is liye hamare 193-symptom dataset par 3D UMAP ka HDBSCAN Silhouette (0.384) 3D t-SNE (0.056) se 6.8× zyada sharp hai."*
- **"Apriori aur FP-Growth ka difference aur runtime result?"** → *"Dono exact same frequent itemsets dete hain (hum ne 100% match verify kiya). High support par candidate sets chhote hote hain to Apriori fast lagta hai, lekin low support (1.0%, 1,231 itemsets) par Apriori ki candidate generation explode hoti hai aur FP-Growth (2-scan FP-tree) use overtake kar leta hai."*
- **"Ward/K-Means kyun rakhe jab HDBSCAN ka Silhouette zyada hai?"** → *"HDBSCAN density aur outlier discovery ke liye best hai (18.3% rare diseases noise mein jaati hain), jabke Ward Hierarchical (16 named groups) har condition ko 100% assign karta hai — dono mil kar complete picture dete hain."*
