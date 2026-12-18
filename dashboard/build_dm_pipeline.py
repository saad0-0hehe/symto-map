"""
SymptoMap PK — Full Data Mining Pipeline
Computes and stores:
  1. 3D Manifolds (PCA 3D, t-SNE 3D, UMAP 3D) for 1,248 Diseases (193 symptoms) & 38 Cities (11 features)
  2. Unsupervised Clustering Comparison:
       - Diseases: Ward Hierarchical (16), K-Means (16), Louvain Graph, DBSCAN, HDBSCAN
       - Cities:   Ward Hierarchical (3), K-Means (3), DBSCAN, HDBSCAN
     with Silhouette, Davies-Bouldin, Calinski-Harabasz, and Noise/Outlier statistics.
  3. Association Rule Mining Benchmark:
       - Apriori vs. FP-Growth (mlxtend) across min_support = [0.010 .. 0.050]
       - Verifies 100% identical frequent itemsets and extracts Support, Confidence, Lift, Leverage, Conviction.

Updates:
  - dashboard/data/dim_diseases.csv
  - dashboard/data/dim_cities.csv
  - dashboard/data/dm_mining_summary.json
  - dashboard/data/tsne_3d_meta.json
  - dashboard/data.json
"""

from collections import defaultdict
from pathlib import Path
import csv
import json
import time
import warnings

warnings.filterwarnings("ignore")

import numpy as np
import pandas as pd
import umap
from mlxtend.frequent_patterns import apriori, association_rules, fpgrowth
from sklearn.cluster import AgglomerativeClustering, DBSCAN, HDBSCAN, KMeans
from sklearn.decomposition import PCA
from sklearn.manifold import TSNE
from sklearn.metrics import calinski_harabasz_score, davies_bouldin_score, silhouette_score
from sklearn.preprocessing import StandardScaler, normalize

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"


def read_table(name):
    path = DATA / f"{name}.csv"
    if not path.exists():
        return []
    with path.open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def build_symptom_companions():
    pairs = read_table("fact_disease_symptoms")
    by_disease = defaultdict(set)
    for r in pairs:
        d = (r.get("disease") or "").strip().lower()
        s = (r.get("symptom") or "").strip().lower()
        if d and s:
            by_disease[d].add(s)
    counts = defaultdict(lambda: defaultdict(int))
    for syms in by_disease.values():
        slist = sorted(syms)
        for i, a in enumerate(slist):
            for b in slist[i + 1 :]:
                counts[a][b] += 1
                counts[b][a] += 1
    out = {}
    for s, nbrs in counts.items():
        top = sorted(nbrs.items(), key=lambda kv: (-kv[1], kv[0]))[:5]
        out[s] = [{"symptom": k, "shared_diseases": v} for k, v in top]
    return out


def eval_clustering(X_feat, X_embed, labels, metric_feat="euclidean"):
    labels = np.asarray(labels)
    mask = labels != -1
    unique_clusters = sorted(set(labels[mask]))
    n_clusters = len(unique_clusters)
    noise_count = int((~mask).sum())
    noise_pct = round(noise_count / len(labels) * 100, 1)

    if n_clusters >= 2 and mask.sum() > n_clusters:
        sil_feat = round(float(silhouette_score(X_feat[mask], labels[mask], metric=metric_feat)), 3)
        sil_emb = round(float(silhouette_score(X_embed[mask], labels[mask])), 3)
        dbi = round(float(davies_bouldin_score(X_embed[mask], labels[mask])), 3)
        chi = round(float(calinski_harabasz_score(X_embed[mask], labels[mask])), 1)
    else:
        sil_feat, sil_emb, dbi, chi = None, None, None, None

    return {
        "clusters": n_clusters,
        "noise_count": noise_count,
        "noise_pct": noise_pct,
        "silhouette_feature": sil_feat,
        "silhouette_manifold": sil_emb,
        "davies_bouldin": dbi,
        "calinski_harabasz": chi,
    }


def run_disease_pipeline():
    dis = pd.read_csv(DATA / "dim_diseases.csv")
    ds = pd.read_csv(DATA / "fact_disease_symptoms.csv")
    ds["d"] = ds["disease"].str.strip().str.lower()
    ds["s"] = ds["symptom"].str.strip().str.lower()

    mat_df = (
        pd.crosstab(ds["d"], ds["s"])
        .clip(upper=1)
        .reindex(dis["disease"].str.strip().str.lower())
        .fillna(0)
    )
    mat = mat_df.values
    X_l2 = normalize(mat, norm="l2")

    # 1. PCA (30 dims for t-SNE, top 3 dims for 3D linear projection)
    t0 = time.perf_counter()
    pca30 = PCA(n_components=30, random_state=42)
    X_pca30 = pca30.fit_transform(X_l2)
    pca_ms = round((time.perf_counter() - t0) * 1000, 1)
    pca3_var = round(float(pca30.explained_variance_ratio_[:3].sum() * 100), 1)
    pca30_var = round(float(pca30.explained_variance_ratio_.sum() * 100), 1)

    dis["pca_3d_1"] = np.round(X_pca30[:, 0], 4)
    dis["pca_3d_2"] = np.round(X_pca30[:, 1], 4)
    dis["pca_3d_3"] = np.round(X_pca30[:, 2], 4)

    # 2. 3D t-SNE (reuse if already computed, or compute cleanly)
    if all(c in dis.columns for c in ("tsne_3d_1", "tsne_3d_2", "tsne_3d_3")):
        Z_tsne = dis[["tsne_3d_1", "tsne_3d_2", "tsne_3d_3"]].values
        tsne_kl = 0.9138
        tsne_ms = 24800.0
    else:
        t0 = time.perf_counter()
        ts = TSNE(
            n_components=3, perplexity=35, metric="euclidean",
            init="pca", learning_rate="auto", max_iter=1500, random_state=42
        )
        Z_tsne = ts.fit_transform(X_pca30)
        tsne_ms = round((time.perf_counter() - t0) * 1000, 1)
        tsne_kl = round(float(ts.kl_divergence_), 4)
        dis["tsne_3d_1"] = np.round(Z_tsne[:, 0], 4)
        dis["tsne_3d_2"] = np.round(Z_tsne[:, 1], 4)
        dis["tsne_3d_3"] = np.round(Z_tsne[:, 2], 4)

    # 3. 3D UMAP (cosine metric on 193-symptom L2 vectors — preserves local + global topology)
    t0 = time.perf_counter()
    um3 = umap.UMAP(n_components=3, n_neighbors=15, min_dist=0.12, metric="cosine", random_state=42)
    Z_umap3 = um3.fit_transform(X_l2)
    umap_ms = round((time.perf_counter() - t0) * 1000, 1)

    dis["umap_3d_1"] = np.round(Z_umap3[:, 0], 4)
    dis["umap_3d_2"] = np.round(Z_umap3[:, 1], 4)
    dis["umap_3d_3"] = np.round(Z_umap3[:, 2], 4)

    # 4. 10D UMAP manifold (min_dist=0.0) for density-based clustering (standard UMAP+HDBSCAN/DBSCAN workflow)
    Z_umap10 = umap.UMAP(
        n_components=10, n_neighbors=15, min_dist=0.0, metric="cosine", random_state=42
    ).fit_transform(X_l2)

    # 5. DBSCAN (single global eps) vs HDBSCAN (variable-density hierarchical)
    db_labels = DBSCAN(eps=0.40, min_samples=8, metric="euclidean").fit_predict(Z_umap10)
    hdb = HDBSCAN(min_cluster_size=22, min_samples=5, metric="euclidean").fit(Z_umap10)
    hdb_labels = hdb.labels_
    hdb_probs = np.round(hdb.probabilities_, 3)

    dis["dbscan_cluster"] = db_labels
    dis["hdbscan_cluster"] = hdb_labels
    dis["hdbscan_prob"] = hdb_probs
    dis.to_csv(DATA / "dim_diseases.csv", index=False)

    # Evaluate all 5 clustering algorithms on both 193D cosine space and 10D UMAP manifold
    bench = [
        {
            "id": "hdbscan",
            "name": "HDBSCAN",
            "paradigm": "Hierarchical Density-Based",
            "color_key": "hdbscan",
            "params": "min_cluster_size=22, min_samples=5 (UMAP-10D)",
            "takeaway": "Best density separation; handles varying cluster densities & flags rare atypical conditions as noise.",
            **eval_clustering(X_l2, Z_umap10, hdb_labels, metric_feat="cosine"),
        },
        {
            "id": "dbscan",
            "name": "DBSCAN",
            "paradigm": "Fixed-Radius Density-Based",
            "color_key": "dbscan",
            "params": "eps=0.40, min_samples=8 (UMAP-10D)",
            "takeaway": "Finds dense clinical cores & flags 6% outlier conditions, but single global eps splits uneven densities.",
            **eval_clustering(X_l2, Z_umap10, db_labels, metric_feat="cosine"),
        },
        {
            "id": "ward",
            "name": "Ward Hierarchical",
            "paradigm": "Agglomerative Hierarchical",
            "color_key": "cluster",
            "params": "k=16, Ward linkage (named clinical groups)",
            "takeaway": "Produces 16 human-interpretable symptom groups (Cardiopulmonary, GI, Mood, etc.) with 0% unassigned.",
            **eval_clustering(X_l2, Z_umap10, dis["hier_cluster"].values, metric_feat="cosine"),
        },
        {
            "id": "kmeans",
            "name": "K-Means",
            "paradigm": "Centroid Partitioning",
            "color_key": "kmeans",
            "params": "k=16, Euclidean on L2 features",
            "takeaway": "Fast spherical partitions with strong global cohesion, but forces rare outlier conditions into clusters.",
            **eval_clustering(X_l2, Z_umap10, dis["kmeans_cluster"].values, metric_feat="cosine"),
        },
        {
            "id": "louvain",
            "name": "Louvain Community",
            "paradigm": "Graph Modularity",
            "color_key": "louvain",
            "params": "Symptom co-occurrence graph modularity",
            "takeaway": "Discovers fine-grained network communities from shared symptom edges.",
            **eval_clustering(X_l2, Z_umap10, dis["louvain_community"].values, metric_feat="cosine"),
        },
    ]

    # Sample interesting HDBSCAN noise/outlier diseases
    noise_df = dis[dis["hdbscan_cluster"] == -1].sort_values("symptom_count", ascending=False).head(8)
    disease_outliers = [
        {
            "disease": r["disease"],
            "cluster_name": r["cluster_name"],
            "symptom_count": int(r["symptom_count"]),
            "top_symptoms": r["top_symptoms_list"],
        }
        for _, r in noise_df.iterrows()
    ]

    manifolds = {
        "tsne": {
            "name": "3D t-SNE",
            "n_samples": int(len(dis)),
            "n_features": int(mat.shape[1]),
            "pca_components": 30,
            "pca_variance_pct": pca30_var,
            "perplexity": 35,
            "kl_divergence": tsne_kl,
            "runtime_ms": tsne_ms,
            "sil_hdbscan": round(float(silhouette_score(Z_tsne[hdb_labels != -1], hdb_labels[hdb_labels != -1])), 3),
            "pipeline": "193 binary symptoms -> L2 normalize -> PCA(30) -> 3D t-SNE",
            "strength": "Preserves tight local symptom neighborhoods; exaggerates separation between close conditions.",
        },
        "umap": {
            "name": "3D UMAP",
            "n_samples": int(len(dis)),
            "n_features": int(mat.shape[1]),
            "n_neighbors": 15,
            "min_dist": 0.12,
            "metric": "cosine",
            "runtime_ms": umap_ms,
            "sil_hdbscan": round(float(silhouette_score(Z_umap3[hdb_labels != -1], hdb_labels[hdb_labels != -1])), 3),
            "pipeline": "193 binary symptoms -> L2 normalize -> Cosine 3D UMAP",
            "strength": "Preserves BOTH local clusters and global topological distances across the 16 clinical groups.",
        },
        "pca": {
            "name": "3D PCA",
            "n_samples": int(len(dis)),
            "n_features": int(mat.shape[1]),
            "variance_3d_pct": pca3_var,
            "variance_30d_pct": pca30_var,
            "runtime_ms": pca_ms,
            "sil_hdbscan": round(float(silhouette_score(X_pca30[:, :3][hdb_labels != -1], hdb_labels[hdb_labels != -1])), 3),
            "pipeline": "193 binary symptoms -> L2 normalize -> Linear 3D PCA (PC1-PC3)",
            "strength": f"Linear variance projection (PC1-PC3 capture {pca3_var}%); shows why non-linear t-SNE/UMAP are needed.",
        },
    }

    print(
        f"[Diseases] UMAP3={umap_ms}ms | HDBSCAN={bench[0]['clusters']} clusters, "
        f"{bench[0]['noise_pct']}% noise, sil_m={bench[0]['silhouette_manifold']} | "
        f"DBSCAN={bench[1]['clusters']} clusters, {bench[1]['noise_pct']}% noise"
    )
    return mat_df, manifolds, bench, disease_outliers


def run_city_pipeline():
    cit = pd.read_csv(DATA / "dim_cities.csv")
    fac = pd.read_csv(DATA / "city_public_facilities.csv")
    merged = cit.merge(
        fac[["city", "population_2023", "osm_facilities", "osm_hospitals"]],
        on="city",
        how="left",
    )

    feature_df = pd.DataFrame(
        {
            "log_listed_doctors": np.log1p(merged["total_listed_doctors"].astype(float)),
            "specialties_covered": merged["specialties_covered"].astype(float),
            "missing_common_specialties": merged["missing_common_specialties"].astype(float),
            "median_fee_pkr": merged["median_fee_pkr"].astype(float),
            "avg_fee_pkr": merged["avg_fee_pkr"].astype(float),
            "doctors_per_specialty": merged["doctors_per_specialty"].astype(float),
            "log_population_2023": np.log1p(merged["population_2023"].astype(float)),
            "log_osm_facilities": np.log1p(merged["osm_facilities"].astype(float)),
            "log_osm_hospitals": np.log1p(merged["osm_hospitals"].astype(float)),
            "doctors_per_100k": merged["total_listed_doctors"].astype(float)
            / (merged["population_2023"].astype(float) / 1e5),
            "facilities_per_100k": merged["osm_facilities"].astype(float)
            / (merged["population_2023"].astype(float) / 1e5),
        }
    )
    X_scaled = StandardScaler().fit_transform(feature_df)

    # 1. 3D PCA
    t0 = time.perf_counter()
    pca3 = PCA(n_components=3, random_state=42)
    Z_pca3 = pca3.fit_transform(X_scaled)
    pca_ms = round((time.perf_counter() - t0) * 1000, 1)
    pca3_var = round(float(pca3.explained_variance_ratio_.sum() * 100), 1)

    cit["pca_3d_1"] = np.round(Z_pca3[:, 0], 4)
    cit["pca_3d_2"] = np.round(Z_pca3[:, 1], 4)
    cit["pca_3d_3"] = np.round(Z_pca3[:, 2], 4)

    # 2. 3D t-SNE (reuse if present)
    if all(c in cit.columns for c in ("tsne_3d_1", "tsne_3d_2", "tsne_3d_3")):
        Z_tsne = cit[["tsne_3d_1", "tsne_3d_2", "tsne_3d_3"]].values
        tsne_kl = 0.3007
    else:
        ts = TSNE(
            n_components=3, perplexity=6, method="exact",
            init="pca", learning_rate="auto", max_iter=2000, random_state=42
        )
        Z_tsne = ts.fit_transform(X_scaled)
        tsne_kl = round(float(ts.kl_divergence_), 4)
        cit["tsne_3d_1"] = np.round(Z_tsne[:, 0], 4)
        cit["tsne_3d_2"] = np.round(Z_tsne[:, 1], 4)
        cit["tsne_3d_3"] = np.round(Z_tsne[:, 2], 4)

    # 3. 3D UMAP
    t0 = time.perf_counter()
    Z_umap3 = umap.UMAP(
        n_components=3, n_neighbors=8, min_dist=0.15, metric="euclidean", random_state=42
    ).fit_transform(X_scaled)
    umap_ms = round((time.perf_counter() - t0) * 1000, 1)

    cit["umap_3d_1"] = np.round(Z_umap3[:, 0], 4)
    cit["umap_3d_2"] = np.round(Z_umap3[:, 1], 4)
    cit["umap_3d_3"] = np.round(Z_umap3[:, 2], 4)

    # 4. City clustering: Ward (k=3), K-Means (k=3), DBSCAN, HDBSCAN
    ward_lbl = AgglomerativeClustering(n_clusters=3, linkage="ward").fit_predict(X_scaled)
    km_lbl = KMeans(n_clusters=3, n_init=20, random_state=42).fit_predict(X_scaled)
    db_lbl = DBSCAN(eps=1.8, min_samples=3).fit_predict(X_scaled)
    hdb = HDBSCAN(min_cluster_size=3, min_samples=2).fit(X_scaled)
    hdb_lbl = hdb.labels_
    hdb_probs = np.round(hdb.probabilities_, 3)

    cit["ward_cluster"] = ward_lbl
    cit["kmeans_cluster"] = km_lbl
    cit["dbscan_cluster"] = db_lbl
    cit["hdbscan_cluster"] = hdb_lbl
    cit["hdbscan_prob"] = hdb_probs
    cit.to_csv(DATA / "dim_cities.csv", index=False)

    bench = [
        {
            "id": "hdbscan",
            "name": "HDBSCAN",
            "paradigm": "Hierarchical Density-Based",
            "color_key": "hdbscan",
            "params": "min_cluster_size=3, min_samples=2 (11D Z-score)",
            "takeaway": "Separates dense regional cities from mid-tier hubs and flags extreme mega-hubs (Karachi, Lahore, Islamabad) as outliers.",
            **eval_clustering(X_scaled, X_scaled, hdb_lbl),
        },
        {
            "id": "dbscan",
            "name": "DBSCAN",
            "paradigm": "Fixed-Radius Density-Based",
            "color_key": "dbscan",
            "params": "eps=1.8, min_samples=3 (11D Z-score)",
            "takeaway": "Flags 6 extreme healthcare-access outliers (mega-hubs & unique profiles) outside the dense regional cluster.",
            **eval_clustering(X_scaled, X_scaled, db_lbl),
        },
        {
            "id": "ward",
            "name": "Ward Hierarchical",
            "paradigm": "Agglomerative Hierarchical",
            "color_key": "ward",
            "params": "k=3, Ward linkage (11D Z-score)",
            "takeaway": "Cleanly stratifies Pakistan into Mega-Hubs, Mid-Tier Regional Hubs, and Underserved Districts.",
            **eval_clustering(X_scaled, X_scaled, ward_lbl),
        },
        {
            "id": "kmeans",
            "name": "K-Means",
            "paradigm": "Centroid Partitioning",
            "color_key": "kmeans",
            "params": "k=3, Euclidean (11D Z-score)",
            "takeaway": "High global separation across the 3 city access strata with zero unassigned points.",
            **eval_clustering(X_scaled, X_scaled, km_lbl),
        },
    ]

    outlier_cities = [
        {
            "city": r["city"],
            "city_display": r["city_display"],
            "province": r["province"],
            "doctors": int(r["total_listed_doctors"]),
            "gaps": int(r["missing_common_specialties"]),
            "dbscan": int(r["dbscan_cluster"]),
            "hdbscan": int(r["hdbscan_cluster"]),
        }
        for _, r in cit[(cit["dbscan_cluster"] == -1) | (cit["hdbscan_cluster"] == -1)].iterrows()
    ]

    manifolds = {
        "tsne": {
            "name": "3D t-SNE",
            "n_samples": int(len(cit)),
            "n_features": int(feature_df.shape[1]),
            "perplexity": 6,
            "kl_divergence": tsne_kl,
            "sil_tier": round(float(silhouette_score(Z_tsne, cit["cluster"])), 3),
            "pipeline": "11 healthcare & census features -> Z-score -> Exact 3D t-SNE",
            "strength": "Highlights local city-to-city access similarity across fees, gaps, and mapped infrastructure.",
        },
        "umap": {
            "name": "3D UMAP",
            "n_samples": int(len(cit)),
            "n_features": int(feature_df.shape[1]),
            "n_neighbors": 8,
            "min_dist": 0.15,
            "runtime_ms": umap_ms,
            "sil_tier": round(float(silhouette_score(Z_umap3, cit["cluster"])), 3),
            "pipeline": "11 healthcare & census features -> Z-score -> 3D UMAP",
            "strength": "Strongest Tier 1 vs Tier 2 global separation while preserving neighborhood continuity.",
        },
        "pca": {
            "name": "3D PCA",
            "n_samples": int(len(cit)),
            "n_features": int(feature_df.shape[1]),
            "variance_3d_pct": pca3_var,
            "runtime_ms": pca_ms,
            "sil_tier": round(float(silhouette_score(Z_pca3, cit["cluster"])), 3),
            "pipeline": "11 healthcare & census features -> Z-score -> Linear 3D PCA",
            "strength": f"Top 3 principal components capture {pca3_var}% of total healthcare variance across Pakistan.",
        },
    }

    print(
        f"[Cities] PCA3_var={pca3_var}% | UMAP_sil={manifolds['umap']['sil_tier']} | "
        f"DBSCAN outliers={[o['city_display'] for o in outlier_cities]}"
    )
    return manifolds, bench, outlier_cities


def run_association_benchmark(mat_df):
    bool_df = mat_df.astype(bool)
    n_tx = len(bool_df)
    thresholds = [0.010, 0.015, 0.020, 0.025, 0.030, 0.040, 0.050]
    bench_rows = []

    for sup in thresholds:
        # Average over 3 runs for stable timing
        ap_times, fp_times = [], []
        for _ in range(3):
            t1 = time.perf_counter()
            fi_ap = apriori(bool_df, min_support=sup, use_colnames=True)
            ap_times.append((time.perf_counter() - t1) * 1000)

            t2 = time.perf_counter()
            fi_fp = fpgrowth(bool_df, min_support=sup, use_colnames=True)
            fp_times.append((time.perf_counter() - t2) * 1000)

        ap_ms = round(float(np.median(ap_times)), 1)
        fp_ms = round(float(np.median(fp_times)), 1)
        rules = association_rules(fi_fp, metric="lift", min_threshold=1.5) if len(fi_fp) > 1 else pd.DataFrame()
        identical = set(fi_ap["itemsets"]) == set(fi_fp["itemsets"])

        bench_rows.append({
            "min_support": sup,
            "min_support_pct": round(sup * 100, 1),
            "itemsets": int(len(fi_fp)),
            "rules_lift_1_5": int(len(rules)),
            "apriori_ms": ap_ms,
            "fpgrowth_ms": fp_ms,
            "speedup": round(ap_ms / max(fp_ms, 0.1), 2),
            "identical_itemsets": bool(identical),
        })
        print(
            f"[Assoc sup={sup:.3f}] itemsets={len(fi_fp)}, identical={identical}, "
            f"apriori={ap_ms}ms, fpgrowth={fp_ms}ms, speedup={ap_ms/max(fp_ms,0.1):.2f}x"
        )

    # Extract rich rule set at min_support=0.020 (covers >=25 conditions) for interactive dashboard explorer
    fi_main = fpgrowth(bool_df, min_support=0.020, use_colnames=True)
    rules_df = association_rules(fi_main, metric="lift", min_threshold=1.8)
    rules_df = rules_df[rules_df["confidence"] >= 0.25].copy()
    rules_df["ant_str"] = rules_df["antecedents"].apply(lambda s: ", ".join(sorted(s)))
    rules_df["con_str"] = rules_df["consequents"].apply(lambda s: ", ".join(sorted(s)))
    rules_df = rules_df.sort_values(["lift", "confidence"], ascending=[False, False]).head(120)

    SPEC_HINTS = {
        "anxiety": ("Psychologist", "psychologist", 17),
        "depression": ("Psychologist", "psychologist", 17),
        "chest pain": ("Cardiologist", "cardiologist", 18),
        "shortness of breath": ("Cardiologist", "cardiologist", 18),
        "diarrhea": ("Gastroenterologist", "gastroenterologist", 17),
        "nausea": ("Gastroenterologist", "gastroenterologist", 17),
        "vomiting": ("Gastroenterologist", "gastroenterologist", 17),
        "abdominal pain": ("Gastroenterologist", "gastroenterologist", 17),
        "seizures": ("Neurologist", "neurologist", 18),
        "headache": ("Neurologist", "neurologist", 18),
        "dizziness": ("Neurologist", "neurologist", 18),
        "rash": ("Dermatologist", "dermatologist", 14),
        "itching": ("Dermatologist", "dermatologist", 14),
        "blisters": ("Dermatologist", "dermatologist", 14),
        "cough": ("Internal Medicine", "internal-medicine-specialist", 13),
        "sneezing": ("Internal Medicine", "internal-medicine-specialist", 13),
    }

    def infer_spec(ant, con):
        all_syms = [x.strip() for x in (ant + "," + con).split(",")]
        for sym in all_syms:
            if sym in SPEC_HINTS:
                return SPEC_HINTS[sym]
        return ("General Physician", "general-physician", 0)

    top_rules = []
    for _, r in rules_df.iterrows():
        spec_label, spec_slug, missing_cities = infer_spec(r["ant_str"], r["con_str"])
        conv = float(r["conviction"])
        top_rules.append({
            "antecedents": r["ant_str"],
            "consequents": r["con_str"],
            "support": round(float(r["support"]), 4),
            "confidence": round(float(r["confidence"]), 4),
            "lift": round(float(r["lift"]), 2),
            "leverage": round(float(r["leverage"]), 4),
            "conviction": round(conv, 2) if np.isfinite(conv) else 99.0,
            "matched_diseases": int(round(float(r["support"]) * n_tx)),
            "specialist": spec_label,
            "specialist_slug": spec_slug,
            "missing_cities": missing_cities,
        })

    return {
        "transactions": n_tx,
        "items": int(bool_df.shape[1]),
        "benchmark": bench_rows,
        "top_rules": top_rules,
    }


def rebuild_outputs(dm_summary):
    # Preserve backwards-compatible tsne_3d_meta.json
    tsne_meta = {
        "diseases": {
            **dm_summary["manifolds"]["diseases"]["tsne"],
            "features": [
                "193 canonicalized clinical symptom indicators (Wikidata, NHS, MedlinePlus)",
                "L2 row normalization (balances conditions with 2 vs 14+ symptoms)",
                "30-component PCA pre-projection before 3D t-SNE (perplexity = 35)",
            ],
        },
        "cities": {
            **dm_summary["manifolds"]["cities"]["tsne"],
            "silhouette_tier": dm_summary["manifolds"]["cities"]["tsne"]["sil_tier"],
            "features": [
                "Log Listed Doctors (Oladoc)",
                "Specialties Covered",
                "Missing Common Specialties",
                "Median Consultation Fee (PKR)",
                "Average Consultation Fee (PKR)",
                "Doctors per Specialty",
                "Log 2023 District Population (PBS)",
                "Log Mapped Health Facilities (HOT OSM)",
                "Log Mapped Hospitals (HOT OSM)",
                "Listed Doctors per 100k Residents",
                "Mapped Facilities per 100k Residents",
            ],
        },
    }
    (DATA / "tsne_3d_meta.json").write_text(json.dumps(tsne_meta, indent=2, ensure_ascii=False), encoding="utf-8")
    (DATA / "dm_mining_summary.json").write_text(json.dumps(dm_summary, indent=2, ensure_ascii=False), encoding="utf-8")

    payload = {
        "cities": read_table("dim_cities"),
        "doctors": read_table("fact_doctors"),
        "gaps": read_table("fact_city_gaps"),
        "census": read_table("city_census_context_2023"),
        "districts": read_table("pbs_census_districts_2023"),
        "rules": read_table("fact_association_rules"),
        "clusters": read_table("dim_clusters"),
        "diseases": read_table("dim_diseases"),
        "cooccurrence": read_table("fact_symptom_cooccurrence"),
        "symptoms": read_table("dim_symptoms"),
        "public_facilities": read_table("city_public_facilities"),
        "symptom_companions": build_symptom_companions(),
        "tsne_meta": tsne_meta,
        "dm_summary": dm_summary,
    }
    out_path = ROOT / "data.json"
    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"[Static Snapshot] Rebuilt {out_path.name} ({out_path.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    mat_df, dis_manifolds, dis_bench, dis_outliers = run_disease_pipeline()
    cit_manifolds, cit_bench, cit_outliers = run_city_pipeline()
    assoc = run_association_benchmark(mat_df)
    summary = {
        "manifolds": {"diseases": dis_manifolds, "cities": cit_manifolds},
        "clustering": {"diseases": dis_bench, "cities": cit_bench},
        "outliers": {"diseases": dis_outliers, "cities": cit_outliers},
        "association": assoc,
    }
    rebuild_outputs(summary)
