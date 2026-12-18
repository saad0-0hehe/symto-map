"""
Updates the SymptoMap PK PowerPoint deck in-place to a 10-slide Data Mining Course edition:
  - Fixes missing [Content_Types].xml override for slide8.xml first so python-pptx loads all 8 slides cleanly
  - Updates Slide 01, Slide 02, Slide 06 with Data Mining pipeline & Apriori vs FP-Growth details
  - Inserts Slide 07 (Unsupervised Clustering: DBSCAN, HDBSCAN, Ward, K-Means, Louvain)
  - Inserts Slide 08 (3D Manifold Learning: PCA vs 3D t-SNE vs 3D UMAP)
  - Renumbers former Slides 07 & 08 to Slides 09 & 10 cleanly
  - Preserves exact 20.0" x 11.25" Apple/Google light aesthetic (#F5F5F7, #FFFFFF, #007AFF, Nunito)
"""

from pathlib import Path
import glob
import io
import json
import zipfile

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parent.parent
DASH = Path(__file__).resolve().parent
DATA = DASH / "data"
TMP_CHARTS = DASH / "_slide_charts"
TMP_CHARTS.mkdir(exist_ok=True)

# Exact theme palette from existing slides
BG_LIGHT = RGBColor(0xF5, 0xF5, 0xF7)
CARD_BG = RGBColor(0xFF, 0xFF, 0xFF)
SOFT_BG = RGBColor(0xED, 0xED, 0xF0)
BLUE = RGBColor(0x00, 0x7A, 0xFF)
BLUE_SOFT = RGBColor(0xE5, 0xF1, 0xFF)
CORAL = RGBColor(0xE0, 0x5A, 0x47)
CORAL_SOFT = RGBColor(0xFD, 0xEB, 0xE7)
GREEN = RGBColor(0x0F, 0x9D, 0x6E)
INK = RGBColor(0x1D, 0x1D, 0x1F)
MUTED = RGBColor(0x6E, 0x6E, 0x73)
LINE = RGBColor(0xE2, 0xE2, 0xE7)
FONT_REG = "Nunito"
FONT_BOLD = "Nunito Bold"
FONT_SEMI = "Nunito Semi-Bold"


def repair_pptx_content_types(pptx_path: Path) -> Path:
    """Ensure every ppt/slides/slideN.xml has an Override in [Content_Types].xml."""
    buf = io.BytesIO()
    with zipfile.ZipFile(pptx_path, "r") as zin, zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zout:
        slide_parts = [f for f in zin.namelist() if f.startswith("ppt/slides/slide") and f.endswith(".xml")]
        for item in zin.infolist():
            raw = zin.read(item.filename)
            if item.filename == "[Content_Types].xml":
                xml = raw.decode("utf-8")
                for sp in slide_parts:
                    part_name = "/" + sp
                    if f'PartName="{part_name}"' not in xml:
                        tag = (
                            f'<Override ContentType="application/vnd.openxmlformats-officedocument.'
                            f'presentationml.slide+xml" PartName="{part_name}"/>'
                        )
                        xml = xml.replace("</Types>", tag + "</Types>")
                raw = xml.encode("utf-8")
            zout.writestr(item, raw)
    fixed = TMP_CHARTS / "repaired_base.pptx"
    fixed.write_bytes(buf.getvalue())
    return fixed


def generate_clustering_chart(summary: dict) -> Path:
    """Generate clean high-DPI clustering benchmark figure for Slide 07."""
    rows = summary["clustering"]["diseases"]
    names = [r["name"].replace(" Hierarchical", "\nHier.").replace(" Community", "\nGraph") for r in rows]
    sils = [r["silhouette_manifold"] for r in rows]
    dbis = [r["davies_bouldin"] for r in rows]
    noises = [r["noise_pct"] for r in rows]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.2, 4.4), dpi=240)
    fig.patch.set_facecolor("#FFFFFF")

    colors = ["#007AFF", "#38BDF8", "#8B5CF6", "#F59E0B", "#94A3B8"]
    y = np.arange(len(names))

    # Left: Manifold Silhouette (higher is better)
    ax1.set_facecolor("#FFFFFF")
    bars = ax1.barh(y, sils, color=colors, height=0.58, edgecolor="none")
    ax1.axvline(0, color="#CBD5E1", linewidth=1)
    ax1.set_yticks(y)
    ax1.set_yticklabels(names, fontsize=10, fontweight="bold", color="#1D1D1F")
    ax1.invert_yaxis()
    ax1.set_title("Manifold Silhouette Score (higher = better)", fontsize=11, fontweight="bold", color="#1D1D1F", pad=10)
    ax1.set_xlim(-0.48, 0.64)
    ax1.spines[["top", "right"]].set_visible(False)
    ax1.spines["left"].set_color("#E2E8F0")
    ax1.spines["bottom"].set_color("#E2E8F0")
    ax1.tick_params(axis="x", colors="#6E6E73", labelsize=9)
    for bar, val, n_pct in zip(bars, sils, noises):
        x_pos = val + (0.015 if val >= 0 else -0.015)
        ha = "left" if val >= 0 else "right"
        lbl = f"{val:.3f}" + (f" ({n_pct:.0f}% noise)" if n_pct > 0 else "")
        ax1.text(x_pos, bar.get_y() + bar.get_height() / 2, lbl, va="center", ha=ha, fontsize=9, fontweight="bold", color="#1D1D1F")

    # Right: Davies-Bouldin Index (lower is better)
    ax2.set_facecolor("#FFFFFF")
    bars2 = ax2.barh(y, dbis, color=colors, height=0.58, edgecolor="none")
    ax2.set_yticks(y)
    ax2.set_yticklabels([""] * len(names))
    ax2.invert_yaxis()
    ax2.set_title("Davies-Bouldin Index (lower = tighter clusters)", fontsize=11, fontweight="bold", color="#1D1D1F", pad=10)
    ax2.set_xlim(0, max(dbis) * 1.25)
    ax2.spines[["top", "right"]].set_visible(False)
    ax2.spines["left"].set_color("#E2E8F0")
    ax2.spines["bottom"].set_color("#E2E8F0")
    ax2.tick_params(axis="x", colors="#6E6E73", labelsize=9)
    for bar, val in zip(bars2, dbis):
        ax2.text(val + 0.06, bar.get_y() + bar.get_height() / 2, f"{val:.2f}", va="center", ha="left", fontsize=9.5, fontweight="bold", color="#1D1D1F")

    plt.tight_layout(pad=1.6)
    out = TMP_CHARTS / "clustering_benchmark.png"
    fig.savefig(out, dpi=240, facecolor="#FFFFFF")
    plt.close(fig)
    return out


def generate_manifolds_chart() -> Path:
    """Generate crisp 3-panel 3D manifold scatter (PCA vs 3D t-SNE vs 3D UMAP) from real data."""
    dis = pd.read_csv(DATA / "dim_diseases.csv")
    palette = [
        "#38BDF8", "#FB7185", "#34D399", "#FBBF24", "#A78BFA", "#2DD4BF",
        "#F97316", "#60A5FA", "#F472B6", "#4ADE80", "#E879F9", "#FACC15",
        "#22D3EE", "#FB923C", "#818CF8", "#A3E635"
    ]
    hdb = dis["hdbscan_cluster"].values
    colors = ["#64748B" if c == -1 else palette[int(c) % len(palette)] for c in hdb]
    alphas = [0.28 if c == -1 else 0.85 for c in hdb]

    fig = plt.figure(figsize=(14.0, 4.7), dpi=240)
    fig.patch.set_facecolor("#0B132B")

    panels = [
        ("3D PCA (Linear Baseline)\n15.1% var · HDBSCAN Sil = -0.07", ("pca_3d_1", "pca_3d_2", "pca_3d_3"), ("PC1", "PC2", "PC3")),
        ("3D t-SNE (Local Manifold)\nKL = 0.91 · HDBSCAN Sil = 0.06", ("tsne_3d_1", "tsne_3d_2", "tsne_3d_3"), ("t-SNE 1", "t-SNE 2", "t-SNE 3")),
        ("3D UMAP (Local + Global)\nCosine · HDBSCAN Sil = 0.38", ("umap_3d_1", "umap_3d_2", "umap_3d_3"), ("UMAP 1", "UMAP 2", "UMAP 3")),
    ]

    for idx, (title, cols, axlbls) in enumerate(panels, 1):
        ax = fig.add_subplot(1, 3, idx, projection="3d")
        ax.set_facecolor("#0B132B")
        ax.xaxis.pane.fill = False
        ax.yaxis.pane.fill = False
        ax.zaxis.pane.fill = False
        ax.xaxis.pane.set_edgecolor((0.35, 0.65, 0.95, 0.16))
        ax.yaxis.pane.set_edgecolor((0.35, 0.65, 0.95, 0.16))
        ax.zaxis.pane.set_edgecolor((0.35, 0.65, 0.95, 0.16))
        ax.grid(True, color=(0.45, 0.72, 0.98, 0.14), linewidth=0.5)

        x, y, z = dis[cols[0]].values, dis[cols[1]].values, dis[cols[2]].values
        noise_m = hdb == -1
        core_m = ~noise_m
        ax.scatter(x[noise_m], y[noise_m], z[noise_m], c="#64748B", s=6, alpha=0.22, depthshade=True, linewidths=0)
        ax.scatter(x[core_m], y[core_m], z[core_m], c=[colors[i] for i in np.where(core_m)[0]], s=11, alpha=0.88, depthshade=True, linewidths=0)
        ax.set_title(title, color="#F8FAFC", fontsize=11, fontweight="bold", pad=6)
        ax.set_xlabel(axlbls[0], color="#7DD3FC", fontsize=8, labelpad=-8)
        ax.set_ylabel(axlbls[1], color="#6EE7B7", fontsize=8, labelpad=-8)
        ax.set_zlabel(axlbls[2], color="#FCD34D", fontsize=8, labelpad=-8)
        ax.set_xticklabels([]); ax.set_yticklabels([]); ax.set_zticklabels([])
        ax.view_init(elev=22, azim=38)

    plt.tight_layout(pad=0.6)
    out = TMP_CHARTS / "manifolds_3d.png"
    fig.savefig(out, dpi=240, facecolor="#0B132B")
    plt.close(fig)
    return out


def add_rounded_card(slide, left, top, width, height, fill_rgb=CARD_BG, border_rgb=None):
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(top), Inches(width), Inches(height))
    shape.adjustments[0] = 0.05
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill_rgb
    if border_rgb:
        shape.line.color.rgb = border_rgb
        shape.line.width = Pt(1.2)
    else:
        shape.line.fill.background()
    return shape


def add_textbox(slide, left, top, width, height, text, font=FONT_REG, size=16, color=INK, bold=False, align=PP_ALIGN.LEFT):
    tb = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    p = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.name = FONT_BOLD if bold else font
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    return tb


def set_slide_bg(slide, color=BG_LIGHT):
    bg = slide.background
    fill = bg.fill
    fill.solid()
    fill.fore_color.rgb = color


def replace_text_in_slide(slide, old_substr, new_text):
    for sh in slide.shapes:
        if not sh.has_text_frame:
            continue
        full = sh.text_frame.text
        if old_substr in full:
            p = sh.text_frame.paragraphs[0]
            if p.runs:
                r0 = p.runs[0]
                fname, fsize, fbold = r0.font.name, r0.font.size, r0.font.bold
                fcolor = r0.font.color.rgb if r0.font.color and r0.font.color.type else None
                sh.text_frame.clear()
                np_p = sh.text_frame.paragraphs[0]
                nr = np_p.add_run()
                nr.text = new_text
                if fname: nr.font.name = fname
                if fsize: nr.font.size = fsize
                if fbold is not None: nr.font.bold = fbold
                if fcolor: nr.font.color.rgb = fcolor
                return True
    return False


def build_clustering_slide(prs, blank_layout, chart_path: Path, summary: dict):
    slide = prs.slides.add_slide(blank_layout)
    set_slide_bg(slide, BG_LIGHT)

    add_textbox(slide, 1.25, 0.83, 12.0, 0.3, "SYMPTOMAP PK  /  07  ·  UNSUPERVISED CLUSTERING", FONT_BOLD, 14, BLUE, True)
    add_textbox(slide, 1.25, 1.28, 17.5, 0.82, "Comparing 5 clustering paradigms: Ward, K-Means, Louvain, DBSCAN & HDBSCAN", FONT_BOLD, 34, INK, True)
    add_textbox(slide, 1.25, 2.22, 17.5, 0.42, "Density-based HDBSCAN achieves the highest manifold cohesion while automatically flagging rare atypical diseases and mega-hub cities as outliers.", FONT_REG, 17, MUTED)

    # Left main card: Benchmark Chart
    add_rounded_card(slide, 1.25, 2.95, 11.75, 5.55, CARD_BG)
    add_textbox(slide, 1.62, 3.22, 11.0, 0.36, "Disease clustering evaluation (1,248 conditions × 193 symptoms → UMAP-10D)", FONT_BOLD, 17, INK, True)
    slide.shapes.add_picture(str(chart_path), Inches(1.48), Inches(3.68), width=Inches(11.30))

    # Right top card: HDBSCAN vs DBSCAN insight
    add_rounded_card(slide, 13.30, 2.95, 5.45, 2.65, CARD_BG)
    add_textbox(slide, 13.68, 3.22, 4.7, 0.28, "WHY HDBSCAN BEATS DBSCAN HERE", FONT_BOLD, 12, BLUE, True)
    add_textbox(slide, 13.68, 3.58, 4.7, 0.72, "0.497", FONT_BOLD, 46, BLUE, True)
    add_textbox(slide, 13.68, 4.38, 4.7, 1.05, "Manifold Silhouette (DBI 0.72) across 19 variable-density clusters — vs. DBSCAN's single global eps (0.377, 23 clusters). Flags 18.3% rare conditions as noise (-1).", FONT_REG, 13.5, INK)

    # Right bottom card: City density outliers
    add_rounded_card(slide, 13.30, 5.85, 5.45, 2.65, CARD_BG)
    add_textbox(slide, 13.68, 6.12, 4.7, 0.28, "DBSCAN & HDBSCAN ON 38 PAKISTAN CITIES", FONT_BOLD, 12, CORAL, True)
    add_textbox(slide, 13.68, 6.46, 4.7, 0.72, "6 Outliers", FONT_BOLD, 42, CORAL, True)
    add_textbox(slide, 13.68, 7.22, 4.7, 1.15, "DBSCAN (eps=1.8, Sil 0.486) isolates Pakistan's dense regional cluster and flags Karachi, Lahore, Islamabad, Hyderabad, Wah Cantt & Ferozewala as extreme access outliers.", FONT_REG, 13.5, INK)

    # Bottom summary banner
    add_rounded_card(slide, 1.25, 8.80, 17.50, 1.65, CARD_BG)
    add_textbox(slide, 1.62, 9.02, 16.75, 0.28, "ALGORITHM SELECTION TAKEAWAY FOR SYMPTOMAP PK", FONT_BOLD, 12, BLUE, True)
    add_textbox(
        slide, 1.62, 9.36, 16.75, 0.95,
        "• Ward Hierarchical (k=16) & K-Means (k=16, feature Sil 0.126) assign 100% of conditions into clean, human-readable clinical groups for public storytelling.\n"
        "• DBSCAN & HDBSCAN complement them by handling uneven densities without pre-specifying k and isolating rare multi-system anomalies & mega-hub outliers.",
        FONT_REG, 14.5, INK,
    )
    return slide


def build_manifolds_slide(prs, blank_layout, chart_path: Path):
    slide = prs.slides.add_slide(blank_layout)
    set_slide_bg(slide, BG_LIGHT)

    add_textbox(slide, 1.25, 0.83, 12.0, 0.3, "SYMPTOMAP PK  /  08  ·  3D DIMENSIONALITY REDUCTION", FONT_BOLD, 14, BLUE, True)
    add_textbox(slide, 1.25, 1.28, 17.5, 0.82, "Visualizing 193 features in 3D: Linear PCA vs. 3D t-SNE vs. 3D UMAP", FONT_BOLD, 34, INK, True)
    add_textbox(slide, 1.25, 2.22, 17.5, 0.42, "Interactive 3D morphing in SymptoMap PK lets users compare linear variance (PCA), local neighborhoods (t-SNE), and global+local topology (UMAP).", FONT_REG, 17, MUTED)

    # Top full-width dark navy visual container with real 3-panel 3D plot
    add_rounded_card(slide, 1.25, 2.90, 17.50, 5.15, RGBColor(0x0B, 0x13, 0x2B))
    slide.shapes.add_picture(str(chart_path), Inches(1.45), Inches(3.02), width=Inches(17.10))

    # 3 Bottom comparison cards
    cards = [
        (
            "3D PCA · LINEAR BASELINE",
            "15.1% vs 87.9%",
            "variance captured in 3 axes",
            "On sparse 193-symptom binary vectors, 3 PCs capture only 15.1% (Sil -0.07). On 11 correlated city metrics, 3 PCs capture 87.9% (Sil 0.59) — showing when linear PCA works vs. fails.",
            MUTED,
        ),
        (
            "3D t-SNE · LOCAL MANIFOLD",
            "KL 0.91",
            "PCA(30) → 3D t-SNE (perplexity 35)",
            "Preserves tight local neighborhoods across 1,248 conditions and 38 cities (KL 0.30). Ideal for inspecting a condition's 5 nearest clinical neighbors, though global spacing is non-linear.",
            BLUE,
        ),
        (
            "3D UMAP · LOCAL + GLOBAL",
            "0.384 Sil",
            "6.8× sharper 3D cluster separation",
            "Cosine 3D UMAP preserves both tight symptom clusters and inter-cluster topology (0.384 HDBSCAN 3D Sil on diseases; 0.456 Tier Sil on cities) — powering our live 3D morphing explorer.",
            GREEN,
        ),
    ]
    for i, (kicker, big, sub, body, accent) in enumerate(cards):
        left = 1.25 + i * 5.93
        add_rounded_card(slide, left, 8.28, 5.63, 2.38, CARD_BG)
        add_textbox(slide, left + 0.30, 8.48, 5.0, 0.24, kicker, FONT_BOLD, 11.5, accent, True)
        add_textbox(slide, left + 0.30, 8.76, 2.6, 0.50, big, FONT_BOLD, 28, accent, True)
        add_textbox(slide, left + 2.85, 8.86, 2.5, 0.42, sub, FONT_SEMI, 11, MUTED, True)
        add_textbox(slide, left + 0.30, 9.32, 5.05, 1.22, body, FONT_REG, 12.2, INK)

    return slide


def reorder_slides(prs, new_order_indices):
    """Reorder prs.slides._sldIdLst according to 0-based indices."""
    sldIdLst = prs.slides._sldIdLst
    items = list(sldIdLst)
    for el in items:
        sldIdLst.remove(el)
    for idx in new_order_indices:
        sldIdLst.append(items[idx])


def main():
    pptx_files = sorted(ROOT.glob("SymptoMap PK*.pptx"))
    if not pptx_files:
        raise FileNotFoundError("Could not find SymptoMap PK .pptx in project root")
    target_pptx = pptx_files[0]
    summary = json.loads((DATA / "dm_mining_summary.json").read_text(encoding="utf-8"))

    # Generate fresh high-DPI charts from real pipeline data
    cluster_chart = generate_clustering_chart(summary)
    manifold_chart = generate_manifolds_chart()

    # Repair missing slide8 content-type so python-pptx reads all 8 original slides cleanly
    repaired = repair_pptx_content_types(target_pptx)
    prs = Presentation(str(repaired))
    print(f"Loaded {len(prs.slides)} original slides from {target_pptx.name}")

    # Update Slide 01 subtitle to reflect Data Mining Course project
    replace_text_in_slide(
        prs.slides[0],
        "Public references, 2026 mapped facilities",
        "Data Mining Course Project · Apriori/FP-Growth, DBSCAN/HDBSCAN & 3D t-SNE/UMAP",
    )

    # Update Slide 02 Preparation block with explicit Data Mining feature engineering
    replace_text_in_slide(
        prs.slides[1],
        "Canonicalized symptoms, matched 38 cities",
        "Built 1,248×193 L2-normalized binary symptom matrix (126/193 Chi-Square significant) & 38×11 Z-scored city matrix; imputed 6.9% missing private fees via specialty medians.",
    )

    # Upgrade Slide 06 into Association Rule Mining: Apriori vs FP-Growth
    replace_text_in_slide(prs.slides[5], "SYMPTOMAP PK  /  06", "SYMPTOMAP PK  /  06  ·  APRIORI vs. FP-GROWTH")
    replace_text_in_slide(
        prs.slides[5],
        "Symptom patterns help target service checks",
        "Association Rule Mining: Apriori vs. FP-Growth on 1,248 conditions",
    )
    replace_text_in_slide(
        prs.slides[5],
        "Co-occurrence suggests useful questions",
        "100% identical itemsets verified (mlxtend); FP-Growth overtakes Apriori at 1.0% min_support (1,231 itemsets, 47.2ms vs 53.9ms)",
    )
    replace_text_in_slide(
        prs.slides[5],
        "Can people reach a psychologist",
        "Anxiety → Depression (Lift 8.36×, Conf 66%) maps straight to Psychologist — missing in 17 of 38 cities.",
    )
    replace_text_in_slide(
        prs.slides[5],
        "Are accessible first-contact services",
        "Chest pain → Shortness of breath (5.53×) & GI nausea+diarrhea (6.75×) map to Cardiologist (18 gaps) & GI (17 gaps).",
    )
    replace_text_in_slide(
        prs.slides[5],
        "Associations are from reference material",
        "FP-Growth avoids Apriori's level-wise candidate explosion via 2-scan FP-tree compression. Rules are educational reference patterns, not diagnoses.",
    )

    # Renumber original Slide 07 -> 09 and Slide 08 -> 10
    replace_text_in_slide(prs.slides[6], "SYMPTOMAP PK  /  07", "SYMPTOMAP PK  /  09")
    replace_text_in_slide(prs.slides[7], "SYMPTOMAP PK  /  08", "SYMPTOMAP PK  /  10")

    # Add Slide 07 (Clustering) and Slide 08 (3D Manifolds) using blank layout
    blank_layout = prs.slide_layouts[6] if len(prs.slide_layouts) > 6 else prs.slide_layouts[-1]
    build_clustering_slide(prs, blank_layout, cluster_chart, summary)   # currently index 8
    build_manifolds_slide(prs, blank_layout, manifold_chart)            # currently index 9

    # Reorder slides: 1..6, NEW 7 (idx 8), NEW 8 (idx 9), old 7->9 (idx 6), old 8->10 (idx 7)
    reorder_slides(prs, [0, 1, 2, 3, 4, 5, 8, 9, 6, 7])

    prs.save(str(target_pptx))
    print(f"Saved updated 10-slide deck to {target_pptx.name}")

    # Verify the saved PPTX reloads cleanly with python-pptx
    check = Presentation(str(target_pptx))
    print(f"Verified reload: {len(check.slides)} slides readable with 0 errors!")
    for idx, sl in enumerate(check.slides, 1):
        titles = [sh.text_frame.text.replace("\n", " ")[:72] for sh in sl.shapes if sh.has_text_frame and sh.text_frame.text.strip()]
        print(f"  Slide {idx:02d}: {' | '.join(titles[:2])}")


if __name__ == "__main__":
    main()
