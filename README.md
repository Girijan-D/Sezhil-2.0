# Sezhil 2.0

**[Open the live dashboard](https://girijan-d.github.io/Sezhil-2.0/)** · **[Open the image scanner](https://girijan-d.github.io/Sezhil-2.0/image.html)**

Sezhil runs tomato leaf screening on a phone, computer or Raspberry Pi. The scanner processes photos locally with MediaPipe and sends plant IDs and readings to Firestore. Pi stations also share one public preview and hardware metrics. The dashboard’s sensor and irrigation panels require a separate data source.

**Experimental.** The model can mistake another species for a tomato and miss disease. Use close-ups of one plant and confirm suspected disease with an agronomist. The field sample fell short of the 90% goal. Do not automate treatment based on these readings.

## Scan a plant

Open the [live scanner](https://girijan-d.github.io/Sezhil-2.0/image.html) in a modern WebAssembly and WebGL capable browser. Choose a photo or select **Scan with camera** and then **Capture & scan**. Allow camera access when requested. The camera requires a secure context, usually HTTPS or localhost. No package installation is needed for a browser scan.

After screening, enter a plant ID such as `B2V3P11` for bed 2, vertical 3, plant 11. To refine a scan, discard the first result, drag over the desired plant and press **Scan selected area**. If the plant is tiny, move closer. Enlarging a few pixels cannot recover leaf detail. The single-plant assumption matters in mixed scenes.

History retains up to 500 results in this browser profile. Export CSV before clearing site data. Browser storage on a shared device is visible to other users of that profile. Manual browser photos remain in memory for preview and rescanning. Clear the photo or leave the page to release it.

## Raspberry Pi 4 and Camera Module 3

Use Raspberry Pi OS with a desktop, Chromium, Python 3 and the working [rpicam-still tool](https://www.raspberrypi.com/documentation/computers/camera_software.html). The supplied adapter uses only the Python standard library. It binds to loopback, serves static scanner assets and passes JPEG bytes from the camera to the browser in memory. It does not expose a network service to the farm. No model compilation, Python ML library or remote inference is needed.

### Automatic startup

On Raspberry Pi OS Desktop with a working Camera Module 3, open a terminal in the extracted repository and run the following as the desktop user. Replace the example ID with the plant in view.

```sh
python3 setup-pi.py B1V1P1
sudo raspi-config
```

Enable desktop auto-login, disable screen blanking and reboot. Keep the repository in place. The desktop starts pi.py in station mode with a dedicated Chromium profile. The scanner runs immediately, then every five minutes while the browser is running. **Scan now** takes another reading. The same region syntax shown below works with setup-pi.py. Run setup-pi.py again to remap plants and reboot. Run `python3 setup-pi.py --disable` to disable the next automatic launch.

### One session

From the extracted project folder, run

```sh
python3 pi.py --plants B1V1P1
```

For two fixed plant positions occupying the left and right halves, use

```sh
python3 pi.py --plants 'B1V1P1:0,0,0.5,1;B1V1P2:0.5,0,0.5,1'
```

Each rectangle gives left, top, width and height as fractions of the 4608 × 2592 frame. Use distinct IDs and non-overlapping regions. Recalibrate if the camera moves. IDs follow this map and cannot be inferred from appearance. **Scan now** uses the same map. Automatic station mode runs headless. Keep the Pi awake. For interactive use keep the scanner tab open. It scans on startup and every five minutes while active. Suspended tabs and sleeping devices interrupt scheduling. The adapter reports a camera error if capture fails. Automatic frames are released after processing. Keep the camera close enough for individual leaf details. At least 128 pixels on the shorter side of a region are required, and 400 pixels enables additional overlapping crops.

For a local desktop preview without Pi hardware, run `python pi.py` without arguments. Open the displayed localhost URL if the default browser does not open. To build a separate self-contained HTML file for manual scanning, run `python portable.py ../image.html`. The modular repository page requires HTTP serving. Offline file support, camera and persistence vary by browser.

## Pi preview and device status

On an existing installation run `git pull --ff-only` in the repository and reboot. The automatic launcher uses headless Chromium with the original five-minute schedule. Keep desktop auto-login enabled. Use the hosted scanner for manual scans.

Every Pi camera capture, including a non-plant scene, publishes a public JPEG preview up to 800 pixels wide. The next successful upload replaces the previous Firestore document at previews/{station}. The latest frame stays available when the device disconnects. Full-resolution frames stay local. Only the newest pending preview is retried. The public dashboard cannot prevent viewers from saving copies. A random installation ID lives in ~/.config/sezhil/station-id. Keep this file to reuse the same slot.

Stations send a heartbeat each minute. The dashboard marks a device offline or delayed after 150 seconds without contact. CPU temperature, current frequency, CPU and RAM usage, analysis duration and a one-second sample of combined network traffic are shown when available. Traffic measures activity, not the maximum connection speed. The dashboard lists up to 100 stations. Public writes are format checked but unauthenticated, so station reports and images can be forged.

For single leaves, use even light and fill the frame. The scanner compares the full region with a central crop and additional tiles for larger views. Weak agreement yields an uncertain result. Expand a diagnosis in the readings table for symptoms to check. No new field accuracy has been measured.

## Plants and camera positions

Automatic numbering assigns one stable source ID per station and position, starting at B1V1P1. Each scheduled capture reuses its positions. For three equal, fixed columns from left to right run `python3 setup-pi.py auto:3` and reboot. A custom list with nonsequential IDs keeps its explicit mapping. Keep the station ID file and camera alignment stable. Position mapping cannot follow plants moved around the frame. The initial automatic reservation requires Firebase connectivity.

Click the latest preview or a position beneath it to open Plants. Enter the operator password to load all history. Accepted automatic Pi scans save immediately with the default position ID. Yellow cards show unconfirmed IDs. The five-minute window is a reminder. The reading remains stored and editable after it ends. Choose Edit plant ID to confirm or reassign one reading. The old plant falls back to its previous reading and the destination keeps its newest reading. Choose Edit plant profile to rename the plant across its full history. Labels are public and apply across history. Raw scan IDs remain stable. Use Correct leaf count to save a verified count for a particular reading. The current preview appears only when its ID and capture time match. Older and unlinked readings are data-only. The model estimates visible regions. Counts, growth and disease require field verification.

## Remote scans and history

Open the [dashboard](https://girijan-d.github.io/Sezhil-2.0/) and enter a plant ID and operator password on the online Pi card. **Scan now** adds one capture without resetting the five-minute timer. The Pi checks for requests every 10 seconds (about 8,640 Firestore reads per station daily). Only the newest request is kept per Pi. Requests expire after 90 seconds. Keep device clocks synchronized.

The ID defaults to B1V1P1. A matching mapped plant uses its configured rectangle. Any other valid ID uses the full frame for that request. To change automatic allocation run `python3 setup-pi.py B2V3P4` and reboot. Running setup without arguments preserves the existing map or creates B1V1P1 on a new installation.

Select a plant ID or open [Plants](https://girijan-d.github.io/Sezhil-2.0/frontend/plants.html) and sign in to page through readings, 30 at a time. Timestamps use the viewing device's local time. The history collection contains no images. Each station overwrites its single public preview document. The current preview remains available if the Pi disconnects.

Firebase Authentication verifies the shared operator account. Firestore rules check its UID for command writes and history reads. The web identifier in firebase-web.json is public. Keep the password out of Git. The browser adds a fixed public prefix to meet the provider's minimum length. This adds no password strength.

## Firestore

Each save automatically sends a typed reading to sezhil-fefd0, collection scans, document B1V1P1-<milliseconds>. Saving a manual reading requires no sign-in. The scanner keeps history locally. Click the cloud button to review failed writes and retry. The Firebase console shows accepted readings. Condition 0–9 follows the ordered conditions list in scan.mjs, -1 means uncertain. greenPct estimates green pigmentation.

Publish firestore.rules for a dedicated database. Anyone can append plausible readings, so submissions can be forged and consume quota. Only the operator can read history. The operator can correct leaf counts and individual reading assignments. Deletions remain denied. The latest collection is public. Each plant ID has one current reading, visible on the dashboard in pages of 20. Use Refresh readings for immediate updates. Older uploads cannot replace newer timestamps. Each visible dashboard checks every five minutes, consuming Firestore reads. Failed uploads retry on reconnect and once a minute while the scanner is open, within the local 500-record buffer. The plant reading documents contain only numeric measurements, stage and ID.

## Model and limits

The 2,782,240-byte TensorFlow Lite model uses quantized weights, a frozen ImageNet MobileNetV2 feature extractor and a new classifier trained off-device on 3,767 internet images. The browser uses the MediaPipe Tasks Vision CPU delegate and processes one crop at a time. [Metrics](metrics.json) are for the exported classifier, before the dashboard's quality checks and voting. Rows are true labels and columns are predictions.

| Evaluation set | Correct | Accuracy | Other crops accepted as tomato at ≥0.90 confidence |
| --- | ---: | ---: | ---: |
| PlantVillage subset | 533 / 579 | 92.1% | 2 / 149 |
| PlantDoc subset | 134 / 190 | 70.5% | 3 / 134 |

On PlantDoc, 118 of the 134 correct results were other crops rejected correctly. Only 16 of 56 tomato images got the right class. Among 20 tomato predictions above the threshold, 9 had the right class. Confidence does not guarantee accuracy. These are image-level splits and may include similar leaves. Neither set measures accuracy on this farm.

Indices 0–9 cover bacterial spot, early blight, late blight, leaf mold, Septoria leaf spot, two-spotted spider mites, target spot, yellow leaf curl virus, mosaic virus and healthy appearance. Index 10 is other crops. The UI rejects weak results, uses −1 when symptom votes disagree, and shows signs to check for each supported condition. Novel diseases may be missed.

Counts use visible connected color regions and geometric heuristics. Leaves may merge or split. Flowers and buds can be confused with highlights or small leaves. Tomatoes means red fruit candidates, while fruits includes green candidates. Stage follows the most advanced visible structure. Pigmentation estimates green share among green, yellow and brown pixels. The health index uses that share and an uncalibrated 35% discount for suspected symptoms. It is omitted when votes disagree. These measures have no validated accuracy. Collect independent farm labels across beds, lighting, distances, diseases and look-alike crops before operational use. Evaluate species precision and recall, per-disease recall, count error and stage accuracy by held-out bed and date. Validate health and pigmentation against defined references.

## Development

Run `node --test test.mjs` with Node 24 and `python -m unittest test_pi` for filtering, upload and camera adapter tests. These use mocked Firebase and camera responses. Validate a real capture and database write separately. GitHub Pages publishes the root of the `main` branch. The root `index.html` forwards visitors to `frontend/index.html`. Check both the home page and `/Sezhil-2.0/image.html`, then test a real scan. The static host needs to serve ES modules and WebAssembly with their regular MIME types.

Training is optional. On a separate workstation with TensorFlow 2.21, NumPy, FlatBuffers, Pillow and requests, run the three scripts in order from a new scratch directory. Run `training/fetch.py`, `training/field.py` and `training/train.py` using their paths from that directory. They fetch [PlantVillage](https://github.com/spMohanty/PlantVillage-Dataset) and [PlantDoc](https://github.com/pratikkayal/PlantDoc-Dataset), download ImageNet weights as needed, and write `leaf.tflite` and `metrics.json` to the scratch directory. The scripts depend on network availability, GitHub API limits and current dataset contents. Review counts and validation before replacing the bundled files. No training photographs are distributed.

The vision runtime files come from [@mediapipe/tasks-vision 0.10.22-rc.20250304](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.22-rc.20250304) under the [Apache License 2.0](MediaPipe-LICENSE.txt). Dataset owners retain rights to their respective images.
