# Sezhil 2.0

**[Open the live dashboard](https://girijan-d.github.io/Sezhil-2.0/)** · **[Open the image scanner](https://girijan-d.github.io/Sezhil-2.0/image.html)**

Sezhil runs tomato leaf screening on a phone, computer or Raspberry Pi. The scanner processes photos locally with MediaPipe and sends plant IDs and readings to Firestore. Each Pi replaces its one public compressed preview in Firestore after every capture. Historical readings stay image-free. The dashboard’s sensor and irrigation panels require a separate data source.

**Experimental.** The model can mistake another species for a tomato and miss disease. Use close-ups of one plant and confirm suspected disease with an agronomist. The field sample fell short of the 90% goal. Do not automate treatment based on these readings.

## Scan a plant

Open the [live scanner](https://girijan-d.github.io/Sezhil-2.0/image.html) in a modern WebAssembly and WebGL capable browser. Choose a photo or select **Scan with camera** and then **Capture & scan**. Allow camera access when requested. The camera requires a secure context, usually HTTPS or localhost. No package installation is needed for a browser scan.

After screening, check the disease result and tap individual green leaflets on the color map to replace the estimated count. Undo removes the last mark and Reset restores the estimate. Choose Save reading and enter a plant ID such as `B2V3P11` for bed 2, vertical 3, plant 11. To refine a scan, drag over the desired plant and press **Scan selected area**. If the plant is tiny, move closer. Enlarging a few pixels cannot recover leaf detail. The single-plant assumption matters in mixed scenes.

The scanner's device log retains up to 500 local results in this browser profile, separate from cloud history. Export CSV before clearing site data. Browser storage on a shared device is visible to other users of that profile. Manual browser photos remain in memory for preview and rescanning. Clear the photo or leave the page to release it. The scanner also clears it after five minutes.

## Raspberry Pi 4 and Camera Module 3

Use Raspberry Pi OS with a desktop, Chromium, Python 3 and the working [rpicam-still tool](https://www.raspberrypi.com/documentation/computers/camera_software.html). The supplied adapter uses only the Python standard library. It binds to loopback, serves static scanner assets and passes JPEG bytes from the camera to the browser in memory. It does not expose a network service to the farm. No model compilation, Python ML library or remote inference is needed.

### Automatic startup

On Raspberry Pi OS Desktop with a working Camera Module 3, open a terminal in the extracted repository and run the following as the desktop user. Replace the example ID with the plant in view.

```sh
python3 setup-pi.py B1V1P1
sudo raspi-config
```

Enter the operator password once when prompted. Setup checks the station account and pairs it through Firebase. Keep ~/.config/sezhil private and never share the previewcredentials.mjs symlink or serve the paired checkout over a network. Enable desktop auto-login, disable screen blanking and reboot. Keep the repository in place. The desktop starts pi.py in station mode with a dedicated Chromium profile. The scanner runs immediately, then every five minutes while the browser is running. **Scan now** takes another reading. The same region syntax shown below works with setup-pi.py. Run setup-pi.py again to remap plants and reboot. Run `python3 setup-pi.py --disable` to disable the next automatic launch.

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

The dashboard opens **Original** and **Color map** side by side. Select **Pi camera & color map** to collapse or reopen them. **Firebase Synced** means the latest readings came from Firestore. Pi availability is shown separately. **Refresh** reconnects the readings listener and keeps the current preview. No additional server is needed for scans. Only the external sensor, zone and fertigation tools use the optional service URL in System Settings.

After pulling this update, run python3 setup-pi.py as the desktop user and reboot. The loopback camera adapter stays private. Use the hosted dashboard on all devices.

The camera sends its full-resolution JPEG through stdout and a no-store loopback response. The processing page releases the bitmap after analyzing the configured positions. The Pi holds one compressed preview in memory until its replacement is ready. Each open dashboard keeps the last successfully decoded image and green layer visible, even when the Pi goes offline or a scan fails. The capture timestamp and age indicate how old the view is. The next complete image replaces both views immediately. No timer clears the preview. Automatic scans and the plant ID window still run on their five-minute schedules.

A new viewer can load the last saved preview even while a Pi is offline. Each viewer subscribes to previews/{stationId}. The station uses its own Firebase identity, authorized by previewWriters/{stationId}. One compressed JPEG replaces the previous document. Manual photos remain on device. Keep the camera pointed only at the crop. Viewers can make copies. Overwriting a document does not guarantee forensic erasure.

Telemetry includes CPU, temperature, RAM and current network traffic. The dashboard marks a station offline after 125 seconds without a heartbeat. A frame can contain people or surroundings even when no plant is recognized. Point the camera only at the crop. Live access and telemetry are public.

## Plants and camera positions

The Pi registers sequential positions in `positions` and reuses each station's mapping across restarts. A scheduled scan immediately saves each position under its default ID. This protects the result even if nobody opens the page within five minutes. The countdown is based on capture time and survives refresh. Amber rows remain flagged until an operator confirms or changes their ID. Changing one reading preserves its original document key, other readings and future camera assignments.

The map highlights green foliage, yellow tissue and red regions. Colors alone cannot identify disease. To correct a Pi count, mark the leaves on the matching preview, select **Save marked leaves** and confirm with the operator password. Progress percentages indicate completed processing stages. A possible disease is an unconfirmed model suggestion and retains Needs review status.

Select **Scan now** on an online Pi, enter the plant ID and operator password, and confirm. A matching configured ID uses that position's crop. Other IDs use the full scene. The Pi polls every ten seconds. Requests expire after 90 seconds and leave the five-minute timer running.

## History and reports

Open [Plants](https://girijan-d.github.io/Sezhil-2.0/frontend/plants.html) and unlock the table with the operator password. The history listener loads all records into memory. Filter on ID, date (including YYYY-MM-DD), stage, diagnosis, status or source. **Download report** creates a UTF-8 CSV of matching readings with UTC timestamps. Clear the search for all readings. The table uses local time. Use **Edit** to change a single ID or verify a leaf count. **Delete** asks for the password again and names the exact record. Removing or moving the latest reading restores the previous one for that plant if available. Cloud deletion cannot erase independent device logs or downloaded reports.

## Firestore

Deploy [firestore.rules](firestore.rules) before updating stations. Only paired station identities can write their corresponding previews. Browser Firebase configuration identifies the public project. The shared operator account uses Firebase Authentication, with in-memory sign-in for history. The password is entered at runtime. Protect that account and monitor usage. Reading submissions, station status, positions and signaling are format checked but unauthenticated. They can be forged or consume quota. Only the operator reads full history, reassigns readings, issues scan commands or deletes records. Deletion requires a recent sign-in.

The scanner uses a typed allowlist and a Firestore commit for `scans/{originalID}-{captureMilliseconds}` and `latest/{id}`. Delayed readings backfill history without overwriting a newer result. Unsent readings retry each minute while the scanner runs, within the 500-record local limit. Each record includes the condition index, diagnosis label, model score, status and available measurements. The condition index maps to symptom details in `scan.mjs`. Failed detections are logged as **Needs review** without invented measurements. The dashboard and history use in-memory Firestore listeners. Editing or deleting checks document versions and updates both views atomically. The [fertigation console](https://girijan-d.github.io/Sezhil-2.0/frontend/tools.html) still needs its own sensor service.

## Detection pipeline

The scanner groups neighboring green cells on a reduced frame, then samples up to three candidate regions at multiple scales directly from the original pixels. Central crops retain the leaf outline and additional tiles check local symptoms. The same color predicate drives segmentation. This can isolate smaller leaves and remove screen borders. Severe glare, tiny targets, blur and mixed species can still defeat screening. The green overlay shows color selection, not a disease map. When disease votes disagree the UI asks for review. Model scores are not measured accuracy.

## Model and limits

Both scan paths run the same 2,782,240-byte MediaPipe model. The MobileNetV2 backbone is frozen. The two classifier layers were fine-tuned off the Pi for eight epochs on 2,633 photos plus mirrored copies. This includes 1,000 further PlantVillage tomato photos. Some PlantDoc training examples overlap the original model's training set.

| Image-level check | Original | Updated |
| --- | ---: | ---: |
| PlantVillage tomatoes, separate controlled check | 171/193 | 177/193 |
| PlantDoc tomato photos, correct class | 18/66 | 22/66 |
| PlantDoc other crops rejected | 142/160 | 152/160 |
| Correct among PlantDoc tomato predictions scoring at least 90% | 8/20 | 7/20 |

[Metrics](metrics.json) compare single images before crop selection and voting. PlantDoc informed model selection, so the figures are exploratory. Identical training files were excluded from the comparison. Similar leaves can occur in both splits. High scores remain unreliable in the field. The dashboard shows the result under Disease screening in Plant health. Verify suspected disease with an agronomist.

Indices 0–9 cover bacterial spot, early blight, late blight, leaf mold, Septoria leaf spot, two-spotted spider mites, target spot, yellow leaf curl virus, mosaic virus and healthy appearance. Index 10 is other crops. For weak or conflicting predictions the scanner retains measurable estimates with condition −1 and marks them **Needs review**. The review score is the mean highest tomato-class score across sampled views. This is an uncalibrated model score. A fruit-only estimate has no leaf score. Uniformly strong other-crop votes without ripe fruit evidence, or an image without measurable features, yield no tomato counts. The Pi logs these as **Unknown**. Novel diseases may be missed.

Counts use visible connected color regions and geometric heuristics. Leaves may merge or split. Flowers and buds can be confused with highlights or small leaves. Tomatoes counts rounded red or orange candidates across the selected frame, while fruits includes green candidates. Stage follows visible reproductive structures. Sparse foliage with few visible leaf regions suggests Sapling. This estimate depends on framing and needs field validation. Pigmentation estimates green share among green, yellow and brown pixels. The health index uses that share and an uncalibrated 35% discount for suspected symptoms. It is omitted for all review readings. These measures have no validated accuracy. Collect independent farm labels across beds, lighting, distances, diseases and look-alike crops before operational use. Evaluate species precision and recall, per-disease recall, count error and stage accuracy by held-out bed and date. Validate health and pigmentation against defined references.

## Development

Run `node --test test.mjs` with Node 24 and `python -m unittest test_pi` for filtering, upload and camera adapter tests. These use mocked Firebase and camera responses. Validate a real capture and database write separately. GitHub Pages publishes the root of the `main` branch. The root `index.html` forwards visitors to `frontend/index.html`. Check both the home page and `/Sezhil-2.0/image.html`, then test a real scan. The static host needs to serve ES modules and WebAssembly with their regular MIME types.

To reproduce the fine-tune, use an empty scratch folder with the original leaf.tflite from acb8897. Install ai-edge-litert 2.5.0, tflite, NumPy, Pillow and requests on the training computer. Run training/fetch.py --extra, training/field.py --extra and training/finetune.py 8 using absolute script paths. Check the download counts before comparing candidate.tflite. Never reuse features.npz across data or backbone changes.

Training the original model is optional. On a separate workstation with TensorFlow 2.21, NumPy, FlatBuffers, Pillow and requests, run the three scripts in order from a new scratch directory. Run `training/fetch.py`, `training/field.py` and `training/train.py` using their paths from that directory. They fetch [PlantVillage](https://github.com/spMohanty/PlantVillage-Dataset) and [PlantDoc](https://github.com/pratikkayal/PlantDoc-Dataset), download ImageNet weights as needed, and write `leaf.tflite` and `metrics.json` to the scratch directory. The scripts depend on network availability, GitHub API limits and current dataset contents. Review counts and validation before replacing the bundled files. No training photographs are distributed.

The vision runtime files come from [@mediapipe/tasks-vision 0.10.22-rc.20250304](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.22-rc.20250304) under the [Apache License 2.0](MediaPipe-LICENSE.txt). Dataset owners retain rights to their respective images.
