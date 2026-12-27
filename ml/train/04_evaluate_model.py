from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd

TRAIN_DIR = Path(__file__).resolve().parent
REPORTS_DIR = TRAIN_DIR / "reports"


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate trained ETS model metrics and optionally plot charts.")
    parser.add_argument("--metrics", default=str(REPORTS_DIR / "metrics.json"))
    parser.add_argument("--out", default=str(REPORTS_DIR / "evaluation_report.json"))
    parser.add_argument("--charts-dir", default=str(TRAIN_DIR / "charts"))
    args = parser.parse_args()

    metrics_path = Path(args.metrics)
    if not metrics_path.exists():
        raise SystemExit(f"Metrics file not found: {metrics_path}. Run 03_train_model.py first.")
    metrics = json.loads(metrics_path.read_text(encoding="utf-8"))

    report = {
        "model_version": metrics.get("version"),
        "trainedAt": metrics.get("trainedAt"),
        "totalRecords": metrics.get("totalRecords"),
        "split": metrics.get("split"),
        "model_metrics": metrics.get("metrics"),
        "baseline_mean_metrics": metrics.get("baseline_mean"),
    }
    m = metrics.get("metrics", {})
    b = metrics.get("baseline_mean", {})
    if m and b:
        report["improvement_vs_baseline"] = {
            "mae_reduction": round(float(b.get("mae", 0)) - float(m.get("mae", 0)), 4),
            "rmse_reduction": round(float(b.get("rmse", 0)) - float(m.get("rmse", 0)), 4),
            "r2_gain": round(float(m.get("r2", 0)) - float(b.get("r2", 0)), 4),
        }
        report["passes_baseline"] = float(m.get("mae", 1e9)) <= float(b.get("mae", 0))

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")

    charts_dir = Path(args.charts_dir)
    charts_dir.mkdir(parents=True, exist_ok=True)
    chart_msg = "Charts skipped (matplotlib not installed)."
    try:
        import matplotlib.pyplot as plt  # type: ignore

        labels = ["MAE", "RMSE", "R2"]
        model_vals = [float(m.get("mae", 0)), float(m.get("rmse", 0)), float(m.get("r2", 0))]
        base_vals = [float(b.get("mae", 0)), float(b.get("rmse", 0)), float(b.get("r2", 0))]
        x = range(len(labels))
        plt.figure(figsize=(7, 4))
        plt.bar([i - 0.2 for i in x], model_vals, width=0.4, label="Model")
        plt.bar([i + 0.2 for i in x], base_vals, width=0.4, label="Baseline (mean)")
        plt.xticks(list(x), labels)
        plt.title("Model vs Baseline")
        plt.legend()
        plt.tight_layout()
        plt.savefig(charts_dir / "model_vs_baseline.png", dpi=150)
        plt.close()
        chart_msg = str(charts_dir / "model_vs_baseline.png")
    except Exception as e:
        chart_msg = f"Charts skipped: {e}"

    report["chart"] = chart_msg
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
