# SymptoMap PK

**Data Mining Disease Symptom Patterns & Healthcare Access Gaps in Pakistan**

SymptoMap PK is an end-to-end Data Mining project and interactive zero-dependency web dashboard combining clinical disease–symptom reference data (`1,248 × 193`), public doctor directory listings (`8,133` profiles across `38` cities), Pakistan Bureau of Statistics (PBS) 2023 Census district populations, HOT OpenStreetMap health facilities (Dec 2026), and official BOS Punjab government hospital bed records.

## Data Mining Techniques Implemented

1. **Association Rule Mining (`mlxtend`) — Apriori vs. FP-Growth**
   - Benchmarked both **Apriori** (level-wise candidate generation) and **FP-Growth** (2-scan FP-tree compression) on the `1,248 × 193` binary disease–symptom transaction matrix across `min_support = 1.0% – 5.0%`.
   - Verified `100%` identical frequent itemsets across all thresholds (`1,231` itemsets at `1.0%` support where FP-Growth overtakes Apriori: `47.2 ms` vs. `53.9 ms`).
   - Extracted Support, Confidence, Lift, Leverage, and Conviction (e.g., `Depression → Anxiety` Lift `8.36×`, `Diarrhea + Nausea → Abdominal Pain + Vomiting` Lift `6.75×`, `Chest Pain → Shortness of Breath` Lift `5.53×`) and mapped top rules directly to regional specialist gaps.

2. **Unsupervised Clustering Benchmark (5 Paradigms)**
   - **HDBSCAN** (Hierarchical Density-Based): `19` variable-density clinical clusters, `18.3%` rare atypical noise/outliers, best manifold cohesion (`Silhouette = 0.497`, `Davies-Bouldin = 0.718`, `Calinski-Harabasz = 1,173.9`).
   - **DBSCAN** (Fixed-Radius Density-Based): `23` disease clusters (`6.0%` noise, `Sil = 0.377`); on Pakistan cities (`eps = 1.8`, `Sil = 0.486`) flags 6 extreme access outliers including **Karachi, Lahore, and Islamabad**.
   - **Ward Hierarchical (`k=16`)**, **K-Means (`k=16`, feature `Sil = 0.126`)**, and **Louvain Graph Community Detection (`63` communities)**.

3. **3D Dimensionality Reduction & Manifold Learning**
   - **3D PCA** (Linear baseline): captures `15.1%` variance on sparse 193-symptom vectors vs. `87.9%` on 11 correlated city features.
   - **3D t-SNE** (Local neighborhood preservation): `PCA(30) → 3D t-SNE` (`KL = 0.9138` diseases, `0.3007` cities).
   - **3D UMAP** (Local + global topology): Cosine 3D UMAP achieves `6.8×` sharper 3D HDBSCAN separation (`0.384` vs. `0.056` t-SNE; `0.456` Tier silhouette on cities), rendered in the dashboard with live 3D morphing.

## Contents

- [`dashboard/`](dashboard/) — interactive dashboard (`index.html`, `app.js`, `styles.css`, `app.py`), 10-slide HTML deck ([`presentation.html`](dashboard/presentation.html)), Roman Urdu script ([`PRESENTATION_SCRIPT_ROMAN_URDU.md`](dashboard/PRESENTATION_SCRIPT_ROMAN_URDU.md)), Data Mining pipeline ([`build_dm_pipeline.py`](dashboard/build_dm_pipeline.py)), and CSV/JSON datasets.
- [`SymptoMap PK — Mapping disease patterns and healthcare access gaps (3).pptx`](SymptoMap%20PK%20%E2%80%94%20Mapping%20disease%20patterns%20and%20healthcare%20access%20gaps%20(3).pptx) — 10-slide Data Mining course presentation deck.

## Run the Dashboard

Install Python 3.10 or newer, then from the `dashboard` folder run:

```bash
python app.py
```

Or double-click `Run Dashboard.bat` on Windows. The dashboard opens at `http://127.0.0.1:8765` using only Python's standard library. To recompute all 3D manifolds, clustering benchmarks, and Apriori/FP-Growth metrics from raw CSVs:

```bash
python dashboard/build_dm_pipeline.py
```

## Interpretation & Limits

- Directory counts describe an Oladoc public snapshot (Dec 2026), not a complete licensed workforce census.
- PBS 2023 population figures are district-level context matched via an explicit crosswalk (Karachi = 7-district aggregate including Keamari = 20.38M).
- Symptom clusters and association rules are derived from educational medical references (Wikidata, NHS, MedlinePlus) — not patient prevalence, diagnosis, or medical advice.
