"""
Generate reproducible 3D t-SNE coordinates for SymptoMap PK:
  1. Diseases (1,248 conditions x 193 binary symptom features -> L2 -> PCA(30) -> 3D t-SNE)
  2. Cities   (38 Pakistan cities x 11 standardized healthcare/census/infrastructure features -> 3D t-SNE)

Updates:
  - dashboard/data/dim_diseases.csv  (adds tsne_3d_1, tsne_3d_2, tsne_3d_3)
  - dashboard/data/dim_cities.csv    (adds tsne_3d_1, tsne_3d_2, tsne_3d_3)
  - dashboard/data/tsne_3d_meta.json (stores algorithm parameters & feature metadata)
  - dashboard/data.json              (rebuilt static snapshot for Vercel deployment)
"""

from collections import defaultdict
from pathlib import Path
import csv
import json
import numpy as np
import pandas as pd
from sklearn.decomposition import PCA
from sklearn.manifold import TSNE
from sklearn.metrics import silhouette_score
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


def compute_disease_tsne_3d():
    dis = pd.read_csv(DATA / "dim_diseases.csv")
    ds = pd.read_csv(DATA / "fact_disease_symptoms.csv")
    ds["d"] = ds["disease"].str.strip().str.lower()
    ds["s"] = ds["symptom"].str.strip().str.lower()

    mat = (
        pd.crosstab(ds["d"], ds["s"])
        .clip(upper=1)
        .reindex(dis["disease"].str.strip().str.lower())
        .fillna(0)
        .values
    )
    X_l2 = normalize(mat, norm="l2")
    pca = PCA(n_components=30, random_state=42)
    X_pca = pca.fit_transform(X_l2)

    tsne = TSNE(
        n_components=3,
        perplexity=35,
        metric="euclidean",
        init="pca",
        learning_rate="auto",
        max_iter=1500,
        random_state=42,
    )
    coords = tsne.fit_transform(X_pca)

    dis["tsne_3d_1"] = np.round(coords[:, 0], 4)
    dis["tsne_3d_2"] = np.round(coords[:, 1], 4)
    dis["tsne_3d_3"] = np.round(coords[:, 2], 4)
    dis.to_csv(DATA / "dim_diseases.csv", index=False)

    sil_km = float(silhouette_score(coords, dis["kmeans_cluster"]))
    meta = {
        "n_samples": int(len(dis)),
        "n_features": int(mat.shape[1]),
        "pca_components": 30,
        "pca_variance_pct": round(float(pca.explained_variance_ratio_.sum() * 100), 1),
        "perplexity": 35,
        "kl_divergence": round(float(tsne.kl_divergence_), 4),
        "silhouette_kmeans": round(sil_km, 3),
        "pipeline": "193 binary symptoms -> L2 normalize -> PCA (30 dims) -> 3D t-SNE",
        "features": [
            "193 canonicalized clinical symptom indicators (Wikidata, NHS, MedlinePlus)",
            "L2 row normalization (balances conditions with 2 vs 14+ symptoms)",
            "30-component PCA pre-projection before 3D t-SNE (perplexity = 35)",
        ],
    }
    print(f"[Diseases 3D t-SNE] n={len(dis)}, kl={meta['kl_divergence']}, pca_var={meta['pca_variance_pct']}%")
    return meta


def compute_city_tsne_3d():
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
    tsne = TSNE(
        n_components=3,
        perplexity=6,
        method="exact",
        init="pca",
        learning_rate="auto",
        max_iter=2000,
        random_state=42,
    )
    coords = tsne.fit_transform(X_scaled)

    cit["tsne_3d_1"] = np.round(coords[:, 0], 4)
    cit["tsne_3d_2"] = np.round(coords[:, 1], 4)
    cit["tsne_3d_3"] = np.round(coords[:, 2], 4)
    cit.to_csv(DATA / "dim_cities.csv", index=False)

    sil_tier = float(silhouette_score(coords, cit["cluster"]))
    meta = {
        "n_samples": int(len(cit)),
        "n_features": int(feature_df.shape[1]),
        "perplexity": 6,
        "kl_divergence": round(float(tsne.kl_divergence_), 4),
        "silhouette_tier": round(sil_tier, 3),
        "pipeline": "11 healthcare & census features -> Z-score standardize -> Exact 3D t-SNE",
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
    }
    print(f"[Cities 3D t-SNE] n={len(cit)}, kl={meta['kl_divergence']}, sil(tier)={meta['silhouette_tier']}")
    return meta


def rebuild_static_json(tsne_meta):
    (DATA / "tsne_3d_meta.json").write_text(
        json.dumps(tsne_meta, indent=2, ensure_ascii=False), encoding="utf-8"
    )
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
    }
    out_path = ROOT / "data.json"
    out_path.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"[Static Snapshot] Wrote {out_path.name} ({out_path.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    meta = {
        "diseases": compute_disease_tsne_3d(),
        "cities": compute_city_tsne_3d(),
    }
    rebuild_static_json(meta)
