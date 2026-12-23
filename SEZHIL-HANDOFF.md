# Sezhil 2.0 · Final project handoff

**23 December 2026 · Field monitoring team**  
[Dashboard](https://girijan-d.github.io/Sezhil-2.0/frontend/index.html#dashboard) · [Image scan](https://girijan-d.github.io/Sezhil-2.0/frontend/index.html#scan) · [Plants](https://girijan-d.github.io/Sezhil-2.0/frontend/index.html#plants) · [Field evaluation](https://girijan-d.github.io/Sezhil-2.0/evaluation.html)

## Release decision

The dashboard can support supervised field trials. Keep a person responsible for disease identification, growth stage, counts and irrigation decisions. The scanner measures visible features only. Camera distance, soil between leaves, lighting, overlapping leaves and partially hidden fruit all affect the results.

## What the team operates

| Component | Responsibility |
|---|---|
| GitHub Pages | Serves the dashboard, embedded scanner and Plants view from main. No end-user installation is needed for manual scans. |
| Raspberry Pi 4 and Camera Module 3 | Background capture every five minutes and on request. Configured camera regions represent plant positions. A missed position must retain its ID. |
| Firebase | Synchronizes readings, station status and commands. The latest compressed preview per station remains visible offline until replaced. Older history is data-only. The current preview is public, so aim the camera only at crops. |
| Shared analyzer | Both camera paths call analyze in scan.mjs. MediaPipe runs leaf.tflite on several views. Shape analysis estimates counts and growth stage. Health is the visibly unaffected fraction. The moisture index compares soil darkness with foliage and is uncalibrated. Missing evidence appears as a dash. |
| Plants | Operators review readings, correct assignments, inspect symptoms and remedies, and export CSV. Protect operator credentials outside this repository. |

## Batch workflow

1. In Image scan, choose **Upload batch**. Supply one image per plant. B2V1P3.jpeg means bed 2, vertical 1, plant 3. Use positive numbers of up to five digits.
2. Files are decoded one at a time. Review progress and the result for each file. A duplicate of an accepted plant ID or a malformed name is skipped. Rename and retry skipped files as needed.
3. Uncheck readings that need review. Choose **Save selected** and compare the synced total with the selection. Reconnect before leaving if readings are pending. Check Plants before repeating a save. Manual image bytes stay in the browser.

## Release checks and unresolved issues

[Dashboard release be2abe4](https://github.com/Girijan-D/Sezhil-2.0/commit/be2abe4) deployed successfully in Pages run 110. [Shared analyzer 144db2f](https://github.com/Girijan-D/Sezhil-2.0/commit/144db2f) adds a three-width estimate for connected leaflets, looks for two lobes in touching red fruit, limits fruit transfer between separate canopy regions, and considers sparse seedlings clipped on one edge. These count and stage rules remain experimental.

| Live browser check | Observed result | Interpretation |
|---|---|---|
| B1V1P10, 12 December field photo | Single and batch both gave Sapling, 17 leaves and 0 red tomatoes. ID prefilled correctly. | Stage matched. The recorded 15 leaves imply an overcount of two, unchanged from baseline. |
| B2V1P3, same session | Sapling, 9 leaves, 0 red tomatoes before and after | No independent count verified. |
| Three-file batch | Two correct IDs and one skipped filename in about 12 seconds | No test entries saved. Production batch write and retry were not exercised. |
| PlantDoc late-blight example | Large brown lesion and blight warning, no specific diagnosis | Missed exact disease. A Vegetative prediction from this single leaf lacks whole-plant support. |
| Non-plant screenshot | Rejected for insufficient detail | Repeat with actual room views. |
| Pi | Offline during checks | Automatic capture, manual trigger, Pi latency and cross-device parity remain unverified on this release. |

The farm images used here do not establish disease labels. Leaf count, tomato count and growth stage were not retrained from annotations. There is insufficient verified coverage to report stage accuracy, health or count error across the farm, or a reliable full-scanner abstention rate. Watch for exposed soil being marked as damage. Do not base treatment on a color overlay.

## Field training and validation

The [browser experiment](https://github.com/Girijan-D/Sezhil-2.0/blob/main/evaluation.html) fitted a small softmax classification layer to the frozen MediaPipe model’s 11 output scores using 239 [PlantDoc](https://github.com/pratikkayal/PlantDoc-Dataset) training photos. It ran 60 passes and evaluated 114 separate files. Git blob identifiers excluded exact duplicates. The original model had already used PlantDoc for selection, so this comparison cannot establish performance on unseen farms. Some source images could be visually related. No local farm photos were added to the public repository.

| Single-image benchmark | Frozen model | Trained layer |
|---|---:|---:|
| All labels correct | 57/114 (50.0%) | 63/114 (55.3%) |
| Exact class on tomato images | 14/69 (20.3%) | 26/69 (37.7%) |
| Other crops correctly rejected | 43/45 (95.6%) | 37/45 (82.2%) |

The trained layer alone would admit more other crops. The release retains the original species gate and uses trained scores to compare disease candidates across whole and partial views. The benchmark forces a single class per photo. The deployed scanner can decline a diagnosis. These percentages do not measure the combined system. The two missing disease classes have no test support. The generic tomato leaf folder cannot establish verified health.

| Class | Photos | Original precision | Original recall | Trained precision | Trained recall |
|---|---:|---:|---:|---:|---:|
| 0 · Bacterial spot | 9 | 18.2% | 22.2% | 16.7% | 22.2% |
| 1 · Early blight | 9 | 33.3% | 11.1% | 30.8% | 44.4% |
| 2 · Late blight | 10 | 100.0% | 20.0% | 55.6% | 50.0% |
| 3 · Leaf mold | 6 | 0.0% | 0.0% | 40.0% | 33.3% |
| 4 · Septoria | 11 | 19.0% | 36.4% | 38.5% | 45.5% |
| 5 · Spider mites | 0 | — | — | — | — |
| 6 · Target spot | 0 | — | — | — | — |
| 7 · Yellow curl | 6 | 100.0% | 33.3% | 66.7% | 33.3% |
| 8 · Mosaic | 10 | 50.0% | 10.0% | 40.0% | 20.0% |
| 9 · Tomato leaf | 8 | 66.7% | 25.0% | 40.0% | 50.0% |
| 10 · Other crop | 45 | 62.3% | 95.6% | 84.1% | 82.2% |

**Confusion matrices** use the class numbers above. Rows are reference labels. Columns are predictions from 0 through 10. A dash in the table means the denominator was zero.

Original

```text
 0 |  2  0  0  0  4  0  0  0  0  0  3
 1 |  2  1  0  0  2  0  0  0  0  0  4
 2 |  3  0  2  1  2  0  0  0  0  0  2
 3 |  1  0  0  0  3  0  0  0  0  0  2
 4 |  2  0  0  0  4  0  0  0  0  0  5
 5 |  0  0  0  0  0  0  0  0  0  0  0
 6 |  0  0  0  0  0  0  0  0  0  0  0
 7 |  1  0  0  0  0  0  0  2  1  0  2
 8 |  0  0  0  0  4  0  0  0  1  1  4
 9 |  0  1  0  0  1  0  0  0  0  2  4
10 |  0  1  0  0  1  0  0  0  0  0 43
```

Trained

```text
 0 |  2  1  0  1  4  0  0  0  0  0  1
 1 |  1  4  1  0  0  0  0  0  0  2  1
 2 |  2  2  5  0  0  0  0  0  1  0  0
 3 |  1  2  0  2  0  0  0  1  0  0  0
 4 |  3  1  0  0  5  0  0  0  0  0  2
 5 |  0  0  0  0  0  0  0  0  0  0  0
 6 |  0  0  0  0  0  0  0  0  0  0  0
 7 |  2  0  0  1  0  0  0  2  1  0  0
 8 |  0  0  1  0  3  0  0  0  2  2  2
 9 |  0  2  0  0  0  0  0  0  1  4  1
10 |  1  1  2  1  1  0  0  0  0  2 37
```

## Operations and next owners

- **Station operator** — Update the existing checkout with `git pull --ff-only origin main` and restart the installed background service or reboot after saving other work. No edits were made to pi.py. If a portable package is used, rebuild it from the updated checkout. Confirm a new timestamp, a replaced preview and the correct ID after both Scan now and one five-minute cycle. Check a second device and verify that loss of connectivity leaves the last preview visible.
- **Field team** — Record plant ID, date, camera, framing, leaflet count, visible ripe and unripe fruit separately, growth stage and expert diagnosis. Include healthy controls, other crops and empty room views. Photograph several growth stages at different distances. A single close leaf rarely proves whole-plant stage.
- **Model owner** — Keep plants and capture sessions together when splitting by farm and date. Reserve a new farm for the final test. Compare identical files and regions through both entry points. Report abstentions, stage accuracy, mean absolute count errors, disease precision and recall, plus latency on Pi and phone. Require fewer false positives on non-tomato controls before replacing the species gate.
- **Maintainer** — Review changes in scan.mjs, app.mjs and evaluation.html. GitHub Pages serves main. If a regression blocks work, revert the affected scanner changes and refresh the versioned module references together. Keep existing readings intact. Confirm Firestore permissions before changing how history or camera frames are shared.
