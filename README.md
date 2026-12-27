# SLMC Coating Kitchen Workbench v5

Offline industrial formulation desktop and mobile application for the Celloloz Pooshesh Sepahan (`ICPS`) `2,450 mm` coated board and carton line.

## Highlights
- **Unified Preset Library:** Single catalog supporting both **Full-Paper Grades** (`CO1–CO5` multi-layer stacks) and **Single-Layer Formulations** (`CO1–CO5` stations) with instant type filters, search, duplicate, edit, and delete.
- **Dedicated Views:** Library, Single-Layer Editor (with segmented sub-tabs and sticky live KPI rail), Full-Paper Builder (with station toggles, preset swapping, inline tweaks, and machine rollups), and Settings & Data.
- **Operator A4 PDF Packets:** Scalable black-on-white print sheets for both single-layer batches and complete multi-layer paper grades (Page 1 grade summary + individual active layer dosing sheets).
- **HMI / Automation JSON & CSV:** Deterministic schemas for PLC/SCADA/HMI integration (single-layer and full-paper multi-layer), full JSON backup/restore, and UTF-8 BOM CSV export.
- **Eye-Friendly RTL UI & Bundled Fonts:** Low-glare dark-slate default with soft warm-gray light toggle, bundled offline `Vazirmatn` webfonts, strict `LTR` isolation for codes/units/numbers, and dedicated `desktop` (Windows) and `android` (touch) layouts.

## Usage
- **Zero-Install Offline Preview:** Double-click `SLMC_Coating_Workbench_Standalone_FA.html` in Edge or Chrome.
- **Run Desktop App (Python 3.10+):** Run `Run_SLMC_App.bat` (saves data locally to `%APPDATA%\ICPS_SLMC_Workbench\database_v5.json`).
- **Build Standalone Windows EXE Locally:** Run `Build_Windows_EXE.bat` (writes full diagnostics to `build_windows_log.txt`).
- **Cloud Builds (GitHub Actions):** Push to GitHub and trigger **Build Windows EXE** (`SLMC_Workbench.exe`) or **Build Android APK** (`SLMC_Workbench_Android.apk`).

See [README_FA.md](README_FA.md) for the Persian guide.
