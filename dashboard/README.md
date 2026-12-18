# SymptoMap PK Dashboard

An interactive, zero-runtime-dependency Python & static-web Data Mining dashboard with a stakeholder healthcare-gaps overview, a live **3D Manifold Explorer (3D t-SNE · 3D UMAP · 3D PCA)**, a **Data Mining Lab (DBSCAN · HDBSCAN · Ward · K-Means · Louvain & Apriori vs. FP-Growth)**, and an eSanjeevani-style **Online Specialist Finder**.

## Run the Dashboard

1. Install Python 3.10 or newer.
2. Open a terminal in `dashboard/`.
3. Run `python app.py` or double-click `Run Dashboard.bat`.
4. Open `http://127.0.0.1:8765` (press `Ctrl+C` to stop).

`presentation.html` provides a browser-based 10-slide Data Mining deck (use arrow keys or navigation buttons).

## Re-running the Data Mining Pipeline

All precomputed 3D coordinates (`tsne_3d_*`, `umap_3d_*`, `pca_3d_*`), density cluster labels (`dbscan_cluster`, `hdbscan_cluster`, `hdbscan_prob`), clustering metrics, and Apriori vs. FP-Growth benchmarks are already saved in `data/` and `data.json`. To regenerate them from raw CSVs (requires `scikit-learn`, `umap-learn`, `mlxtend`, `pandas`, `numpy`):

```bash
python build_dm_pipeline.py
```

## Dashboard Sections

- **01–02 · City Map & Specialty Coverage Matrix:** Geographic hub concentration (90.8% in 7 hubs) and 287 missing common specialties across 29 cities.
- **03 · Symptom Patterns & Care Gaps:** Connects mined clinical symptom links directly to missing Pakistani specialists.
- **04 · Public Infrastructure & Census (2023–2026):** HOT OSM Dec 2026 mapped health facilities + official BOS Punjab government hospital beds vs. PBS 2023 Census.
- **05 · Global Solutions & Pakistan Scenario Simulator:** India eSanjeevani, Thailand CPIRD, Brazil Mais Médicos + interactive coverage model.
- **06 · 3D Manifold & Density Clustering Explorer:** Orbit 360°, morph smoothly between **3D t-SNE**, **3D UMAP**, and **3D PCA**, color by **HDBSCAN / DBSCAN** (with outlier/noise highlighting), **Ward**, **K-Means**, or **Louvain**, isolate clusters, and inspect 5 nearest 3D neighbors.
- **07 · Data Mining Lab:** Quantitative clustering evaluation table (Silhouette, Davies-Bouldin, Calinski-Harabasz, Noise %) + **Apriori vs. FP-Growth** empirical benchmark & interactive association rule explorer.
- **Find a Specialist:** Filter 8,133 Oladoc profiles by city, specialty, fee cap, clinic name, or symptom reference.
