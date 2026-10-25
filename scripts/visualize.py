#!/usr/bin/env python3
"""
Turn validated MapReduce output into charts, CSV tables and an executive summary.

Revenue values in results/output are integer minor units. This script converts
to pounds only for display/export.
"""
import argparse
import csv
import json
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATASET_TYPE = os.environ.get("RETAIL_DATASET_TYPE", "real")  # real | synthetic
IS_SYNTHETIC = DATASET_TYPE in ("synthetic", "synthetic_benchmark")
RESULTS_DIR = os.environ.get("RETAIL_RESULTS_DIR",
                             os.path.join(ROOT, "results", "synthetic" if IS_SYNTHETIC else "real"))
OUTPUT_DIR = os.environ.get("RETAIL_OUTPUT_DIR", os.path.join(RESULTS_DIR, "output"))
GRAPH_DIR = os.path.join(RESULTS_DIR, "graphs")
SUMMARY_DIR = os.path.join(RESULTS_DIR, "summary")
QUALITY_REPORT = os.path.join(RESULTS_DIR, "data_quality_report.json")
MANIFEST_PATH = os.path.join(RESULTS_DIR, "run_manifest.json")
DATASET_TAG = "SYNTHETIC BENCHMARK - not business data" if IS_SYNTHETIC else "Real data - UCI Online Retail"


def load_manifest():
    try:
        with open(MANIFEST_PATH, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


MANIFEST = load_manifest()
PARTIAL_MONTHS = set(MANIFEST.get("partial_months", []))
# Shifted synthetic dates repeat the same seasonality 8 times: month-level trends are artifacts.
TREND_VALID = not (IS_SYNTHETIC and MANIFEST.get("date_mode", "shift") == "shift")


def pretty(label):
    """Same capitalisation as the API (backend._pretty): 'T-LIGHT' -> 'T-light'."""
    return " ".join(w.capitalize() for w in label.lower().split())

BAR_COLOR = "#2a78d6"
TEXT = "#0b0b0b"
MUTED = "#52514e"
GRID = "#e4e3df"
SURFACE = "#fcfcfb"


def read_job(job, cast):
    rows = []
    with open(os.path.join(OUTPUT_DIR, job, "part-00000"), encoding="utf-8") as f:
        for line in f:
            key, _, value = line.rstrip("\n").rpartition("\t")
            rows.append((key, cast(value)))
    return rows


def write_summary(name, header, rows):
    os.makedirs(SUMMARY_DIR, exist_ok=True)
    with open(os.path.join(SUMMARY_DIR, name), "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        writer.writerows(rows)


def pounds(pence):
    return pence / 100


def product_label(key):
    return key.split("|", 1)[1] if "|" in key else key


def stock_code(key):
    return key.split("|", 1)[0] if "|" in key else ""


def money(v, _=None):
    v = pounds(v)
    if v >= 1e6:
        return f"£{v / 1e6:.1f}M"
    if v >= 1e3:
        return f"£{v / 1e3:.0f}K"
    return f"£{v:.0f}"


def count(v, _=None):
    return f"{v / 1e3:.0f}K" if v >= 1e3 else f"{v:.0f}"


def style_axes(ax, title, subtitle):
    ax.set_facecolor(SURFACE)
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    ax.spines["bottom"].set_color(GRID)
    ax.tick_params(colors=MUTED, length=0, labelsize=9)
    ax.set_title(title, loc="left", fontsize=13, fontweight="bold", color=TEXT, pad=22)
    ax.text(0, 1.02, subtitle, transform=ax.transAxes, fontsize=9, color=MUTED)
    ax.text(1, 1.02, DATASET_TAG, transform=ax.transAxes, fontsize=8.5, color="#b45309" if IS_SYNTHETIC else MUTED,
            ha="right", fontweight="bold" if IS_SYNTHETIC else "normal")


def barh_chart(rows, title, subtitle, fmt, filename, products=True):
    labels = [
        pretty(product_label(k)) if products else k
        for k, _ in rows
    ][::-1]
    values = [v for _, v in rows][::-1]

    fig, ax = plt.subplots(figsize=(10, 0.45 * len(rows) + 1.6), facecolor=SURFACE)
    bars = ax.barh(labels, values, color=BAR_COLOR, height=0.7)
    style_axes(ax, title, subtitle)
    ax.xaxis.set_major_formatter(FuncFormatter(fmt))
    ax.grid(axis="x", color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)
    ax.tick_params(axis="y", labelcolor=TEXT)
    for bar, v in zip(bars, values):
        ax.text(bar.get_width(), bar.get_y() + bar.get_height() / 2, "  " + fmt(v),
                va="center", fontsize=8.5, color=MUTED)
    ax.set_xlim(0, max(values) * 1.12)
    fig.tight_layout()
    fig.savefig(os.path.join(GRAPH_DIR, filename), dpi=150)
    plt.close(fig)


def monthly_chart(rows, filename):
    months = [k for k, _ in rows]
    values = [v for _, v in rows]
    x = list(range(len(months)))

    fig, ax = plt.subplots(figsize=(11, 5), facecolor=SURFACE)
    ax.plot(x, values, color=BAR_COLOR, linewidth=2, marker="o", markersize=5)
    for i, m in enumerate(months):  # partial / edge months drawn hollow
        if m in PARTIAL_MONTHS:
            ax.plot(i, values[i], marker="o", markersize=7, markerfacecolor=SURFACE,
                    markeredgecolor=BAR_COLOR, linestyle="none")
    subtitle = ("Dates were shifted 1-8 years: seasonality repeats; trends and peaks are artifacts"
                if not TREND_VALID else "Hollow markers are partial months")
    style_axes(ax, "Monthly Revenue", subtitle)
    ax.yaxis.set_major_formatter(FuncFormatter(money))
    ax.grid(axis="y", color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)
    ax.set_ylim(0, max(values) * 1.15)
    step = 1 if len(months) <= 18 else 3 if len(months) <= 48 else 6
    ax.set_xticks(x[::step])
    ax.set_xticklabels(months[::step], rotation=45, ha="right")

    full = [i for i, m in enumerate(months) if m not in PARTIAL_MONTHS] or x
    if TREND_VALID:
        peak = max(full, key=values.__getitem__)
        ax.annotate(f"Peak {months[peak]}: {money(values[peak])}",
                    (peak, values[peak]), xytext=(0, 10), textcoords="offset points",
                    ha="center", fontsize=9, color=TEXT)
    for i in x:
        if months[i] in PARTIAL_MONTHS and i in (0, len(x) - 1):
            ax.annotate(money(values[i]) + " (partial)", (i, values[i]),
                        xytext=(-8, -14) if i else (8, 8), textcoords="offset points",
                        ha="right" if i else "left", fontsize=8.5, color=MUTED)
    fig.tight_layout()
    fig.savefig(os.path.join(GRAPH_DIR, filename), dpi=150)
    plt.close(fig)


def write_executive_summary(product_rev, country_rev, product_qty, monthly, top):
    quality = {}
    if os.path.exists(QUALITY_REPORT):
        with open(QUALITY_REPORT, encoding="utf-8") as f:
            quality = json.load(f)

    total_rev = sum(v for _, v in product_rev)
    top_rev = product_rev[0]
    top_qty = product_qty[0]
    leader_country = country_rev[0]
    top_country_share = 100 * leader_country[1] / total_rev
    top5_country_share = 100 * sum(v for _, v in country_rev[:5]) / total_rev
    full_months = [kv for kv in monthly if kv[0] not in PARTIAL_MONTHS] or monthly
    best_month = max(full_months, key=lambda kv: kv[1])
    changes = [(full_months[i][0], full_months[i][1] - full_months[i - 1][1])
               for i in range(1, len(full_months))]
    strongest = max(changes, key=lambda kv: kv[1]) if changes else None
    weakest = min(changes, key=lambda kv: kv[1]) if changes else None
    counts = quality.get("counts", {})

    path = os.path.join(SUMMARY_DIR, "executive_summary.md")
    with open(path, "w", encoding="utf-8") as f:
        f.write("# Executive Summary\n\n")
        if IS_SYNTHETIC:
            f.write("**Dataset:** Synthetic retail benchmark derived from resampling the real UCI Online Retail data. "
                    "These figures validate the pipeline at scale and must not be read as business performance.\n\n")
        else:
            f.write("**Dataset:** UCI Online Retail (UK online retailer, Dec 2010 - Dec 2011), cleaned. "
                    "Revenue is gross of returns and excludes rows without a CustomerID.\n\n")
        f.write(f"- Total validated revenue is £{pounds(total_rev):,.2f} across "
                f"{len(product_rev):,} products and {len(country_rev):,} countries.\n")
        f.write(f"- Highest revenue product: {pretty(product_label(top_rev[0]))} "
                f"at £{pounds(top_rev[1]):,.2f}. Highest-volume product: "
                f"{pretty(product_label(top_qty[0]))} with {top_qty[1]:,} units. "
                "These rankings differ because unit price and unit volume are separate drivers.\n")
        f.write(f"- {leader_country[0]} contributes {top_country_share:.1f}% of revenue; "
                f"the top five countries contribute {top5_country_share:.1f}%, so market revenue is concentrated.\n")
        if TREND_VALID:
            f.write(f"- Best full month: {best_month[0]} at £{pounds(best_month[1]):,.2f}. ")
            if strongest and weakest:
                f.write(f"Strongest month-over-month gain: {strongest[0]} "
                        f"(+£{pounds(strongest[1]):,.2f}); weakest change: {weakest[0]} "
                        f"({pounds(weakest[1]):+,.2f} pounds). ")
            if PARTIAL_MONTHS:
                f.write("Partial months (" + ", ".join(sorted(PARTIAL_MONTHS)) + ") are excluded from these comparisons.")
            f.write("\n")
        else:
            f.write("- Month-level trends are not reported: synthetic dates were shifted 1-8 years, so the same "
                    "seasonality repeats and peaks/edge months are artifacts.\n")
        if counts and not IS_SYNTHETIC:
            f.write(f"- Data-quality caveat: {counts.get('matched_cancellations', 0):,} cancellations were matched, "
                    f"{counts.get('ambiguous_cancellations', 0):,} were ambiguous, and "
                    f"{counts.get('unmatched_cancellations', 0):,} were unmatched. "
                    "Ambiguous cancellations are reported as a limitation rather than reconciled by guesswork.\n")
        f.write(f"\nTop {top} rankings are in the CSV tables in this directory.\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--top", type=int, default=10, help="rows per ranking (default 10)")
    top = parser.parse_args().top
    os.makedirs(GRAPH_DIR, exist_ok=True)

    by_value = lambda kv: (-kv[1], kv[0])

    product_rev = sorted(read_job("sales_by_product", int), key=by_value)
    total_rev = sum(v for _, v in product_rev)
    write_summary("top_products_by_revenue.csv",
                  ["rank", "stock_code", "product", "revenue", "share_pct"],
                  [(i, stock_code(k), product_label(k), f"{pounds(v):.2f}",
                    f"{100 * v / total_rev:.2f}")
                   for i, (k, v) in enumerate(product_rev[:top], 1)])
    barh_chart(product_rev[:top], f"Top {top} Products by Revenue",
               f"Total revenue across {len(product_rev):,} products: {money(total_rev)}",
               money, "1_sales_by_product.png")

    country_rev = sorted(read_job("sales_by_country", int), key=by_value)
    write_summary("revenue_by_country.csv", ["rank", "country", "revenue", "share_pct"],
                  [(i, k, f"{pounds(v):.2f}", f"{100 * v / total_rev:.2f}")
                   for i, (k, v) in enumerate(country_rev, 1)])
    top_country_share = 100 * country_rev[0][1] / total_rev
    barh_chart(country_rev[:top], f"Top {top} Countries by Revenue",
               f"{country_rev[0][0]} accounts for {top_country_share:.1f}% of revenue; "
               f"{len(country_rev)} countries in total",
               money, "2_sales_by_country.png", products=False)

    product_qty = sorted(read_job("top_selling_products", int), key=by_value)
    total_qty = sum(v for _, v in product_qty)
    write_summary("top_products_by_quantity.csv",
                  ["rank", "stock_code", "product", "units_sold", "share_pct"],
                  [(i, stock_code(k), product_label(k), v, f"{100 * v / total_qty:.2f}")
                   for i, (k, v) in enumerate(product_qty[:top], 1)])
    barh_chart(product_qty[:top], f"Top {top} Products by Units Sold",
               f"Total units sold: {total_qty:,}",
               count, "3_top_selling_products.png")

    monthly = sorted(read_job("monthly_sales", int))
    write_summary("monthly_revenue.csv", ["month", "revenue", "change_pct"],
                  [(m, f"{pounds(v):.2f}",
                    "" if i == 0 else f"{100 * (v - monthly[i - 1][1]) / monthly[i - 1][1]:.2f}")
                   for i, (m, v) in enumerate(monthly)])
    monthly_chart(monthly, "4_monthly_sales.png")
    write_executive_summary(product_rev, country_rev, product_qty, monthly, top)

    print(f"Graphs  -> {GRAPH_DIR}")
    print(f"Tables  -> {SUMMARY_DIR}")
    print(f"\nTotal revenue: {money(total_rev)} ({pounds(total_rev):,.2f})")
    print(f"Top product by revenue : {product_label(product_rev[0][0])} ({money(product_rev[0][1])})")
    print(f"Top product by quantity: {product_label(product_qty[0][0])} ({product_qty[0][1]:,} units)")
    print(f"Top country            : {country_rev[0][0]} ({top_country_share:.1f}%)")
    if TREND_VALID:
        full = [kv for kv in monthly if kv[0] not in PARTIAL_MONTHS] or monthly
        best = max(full, key=lambda kv: kv[1])
        print(f"Best full month        : {best[0]} ({money(best[1])})")
    else:
        print("Best month             : n/a (synthetic dates shifted; trends are artifacts)")
    print(f"Executive summary      : {os.path.join(SUMMARY_DIR, 'executive_summary.md')}")


if __name__ == "__main__":
    main()
