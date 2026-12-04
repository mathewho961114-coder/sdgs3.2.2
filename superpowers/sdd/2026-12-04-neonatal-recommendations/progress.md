# SDD ledger — plan: docs/superpowers/plans/2026-12-04-neonatal-recommendations.md

Setup: the writable workspace and the supplied source directory are not Git checkouts, so no managed or Git worktree can be created. Work in the current writable workspace, then sync the reviewed source files back to the supplied project path.

Pre-flight: Task 1 provides the recommendation API and per-region year metadata consumed by Task 2; the response fields are defined in the design. Task 3 consumes the existing PORT binding and SQLite DATABASE_PATH contract. Task 4 reviews all outputs.

Ruling: Developer instructions prohibit adding or running tests unless requested, so the TDD test-file and test-suite steps are skipped; use syntax checks and required manual browser/API verification instead — this reduces automated regression coverage if an edge case is missed.

Task 1: complete — copied the seven user-specified source files to the writable workspace; added the SQLite schema/seed and recommendation API with per-region year metadata. Evidence: Python compile and JSON parse succeeded; browser loaded the API data for Australia and Taiwan; selecting HKG returned a null rate and all 6 recommendations.

Task 2: complete — added the recommendations tab, dual-column desktop layout, responsive stack, and keyword search. Evidence: search for 感染 returned one matching recommendation; Taiwan 2024 and 2012 showed different rate values with the same recommendation set; mobile viewport 390 px had document width 375 px and one content column; original chart rendered an SVG, table had 75 rows, and ranking had 17 bars; browser console reported no errors or warnings.

Task 3: complete — added Render Blueprint, `.gitignore`, and setup/deployment guidance. Blueprint field names were checked against Render's current official reference.

Task 4: complete — independent whole-change review found and prompted fixes for the top-level `rate` field, stale country/year display during fetch, irrelevant CSV control in recommendation mode, and SQLite connection closing. No critical findings remained after fixes.

Post-review verification: Python compilation, JavaScript syntax check, and seed JSON parse succeeded. Manual browser/API checks confirmed the metadata endpoint, an invalid country/year query returning HTTP 400, the Taiwan 2024 rate (2.78) with six shared recommendations, Australia year options updating to its available range (2023–1968), HKG's disabled year selector and null rate while retaining the six directions, and keyword search for 感染 filtering to one direction. Browser error/warning logs are empty. The UI was restored to Taiwan 2024 for the preview. Earlier responsive and existing-chart/table/ranking checks remain recorded above.

Write-back: complete — copied the nine reviewed backend/frontend/content/deployment files to `C:\Users\matth\OneDrive\桌面\sdg`. SHA-256 comparisons match for every copied file. The copy list excluded `data.json` and `requirements.txt`; both remain present in the target project.

Follow-up UI refinement: moved recommendations filters into the same left sidebar used by the original query page; the recommendations tab exposes one year selector and both selectors start at `未選擇`. The generic recommendation API now supports browsing shared directions before a country/year is chosen. Browser review at 1440 px matched the requested sidebar/content layout; at 390 px document width was 375 px with no horizontal overflow. Selecting Australia left year unselected, selecting 2023 showed rate 2.31, and keyword 感染 filtered to one card. Browser console had no errors or warnings. Synced `server.py` and the three static files to `C:\Users\matth\OneDrive\桌面\sgds3.2.2`; SHA-256 comparisons matched.
