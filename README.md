# Voice-to-Visual Agent

Speak a UI bug, get an annotated screenshot and a structured bug report.

You share a browser tab, say **"Hey Visual"**, then say something like *"Capture this screen and circle the login button. It should be green."* The agent then:

1. records the instruction,
2. transcribes it locally,
3. understands it,
4. captures the shared tab,
5. asks a vision model to find the element,
6. draws the annotation, and
7. creates a draft report.

You can review and edit the draft, then save it by voice or with a click.

The agent only documents bugs. It never clicks, types into, or changes the application you are testing.

```
Browser (Next.js)                                   Python backend (FastAPI)
─────────────────                                   ────────────────────────
mic → AudioWorklet → 16 kHz PCM16 ──WS binary──▶  openWakeWord + Silero VAD (local)
                                                        │ wake → record → end of speech
                                                        ▼
                                                    faster-whisper INT8 (local CPU)
                                                        ▼
                                                    rule-based command parser
getDisplayMedia(tab) ◀── screenshot.request ───────     ▼
 frame grabbed at end of speech ──HTTP upload──▶  image validation (Pillow + OpenCV)
                                                        ▼
                                                    VisionProvider → Gemini (structured JSON)
                                                        │   └─ optional PaddleOCR fallback
                                                        ▼
                                                    annotation renderer (Pillow/OpenCV)
canvas editor ◀──────── draft.ready ────────────  SQLite + local file storage
save (REST PUT) ──────────────────────────────▶  re-render annotated PNG, status=saved
```

## Features

- **Voice agent**
  - Start and stop the agent; microphone and tab-sharing permission flows.
  - Live status for the 11 agent states, a mic level meter, wake-word and speech indicators, and the current transcription.
  - A **Record command** button for when wake-word detection fails.
  - Typed commands for when transcription fails.
- **Local audio only.**
  - Wake-word detection, voice activity detection (VAD) and speech-to-text all run on your machine.
  - Microphone audio is never sent to Gemini or any other cloud service.
  - Raw audio is not stored unless you set `RETAIN_AUDIO=true`.
- **Wake word, two local engines.** You can enable both at once.
  - **openWakeWord** neural models. The default model is `hey_jarvis`; you can also use a custom `hey_visual.onnx` (see below).
  - **Soft voices.** Quiet microphone input is boosted (up to 4×, `INPUT_MAX_GAIN`) before wake-word and speech detection, and the wake threshold is `0.4`, so a lower-voiced "Hey Jarvis" still wakes the agent. Loud speech is never changed, and background hiss doesn't raise the gain. "Hey Jarvis" is also a transcript-spotting phrase, as a backup for the neural model.
  - **Greeting on share.** When you start sharing a tab, Jarvis says "Hey! Jarvis this side. Tell me what you want me to mark." and then records your answer straight away, with no wake word, for up to 12 seconds (`SHARE_GREETING`, `SHARE_GREETING_REPLY_SECONDS`). If you say nothing, it goes back to waiting for "Hey Jarvis".
  - **Accurate marks.** Every box from the AI is checked against the screenshot before it is drawn. The text on screen (for example "TOTAL INVOICED") and the real card and button edges are used to move a misplaced mark onto its element and to tighten a loose one (`VISION_REFINE`). Saying "redo the circles" or "they're in the wrong place" re-locates the marks on the current draft.
  - **Transcript keyword spotting.** Short speech segments are transcribed with Whisper and fuzzy-matched against `WAKE_PHRASE` ("Hey Visual", including mishearings such as "Hey Vishal"). This needs no training. You can say the wake phrase and the command in one breath.
- **Command understanding.**
  - A deterministic parser handles these intents: `capture_screen`, `annotate_element`, `highlight_region`, `add_comment`, `save_report` and `cancel`.
  - It extracts the target and the requested change, builds a reviewer comment, and picks a sensible default shape.
  - It understands some Hinglish, such as *"is button ka color hara hona chahiye"*.
- **Screen capture.**
  - Uses `getDisplayMedia` for browser-tab sharing at the tab's native resolution.
  - The frame is grabbed the moment you finish speaking and tied to that instruction through `utterance_id` and `request_id`.
  - It handles stopped sharing, denied permission and unsupported browsers.
- **AI vision.**
  - Uses a `VisionProvider` abstraction. The Gemini implementation uses the official `google-genai` SDK with a structured JSON schema.
  - Gemini returns boxes on a 0–1000 grid, which are validated and scaled to the original screenshot's pixels.
  - Invalid, whole-image or low-confidence boxes are never drawn. They appear as dashed **suggestions** for you to accept, or you draw the box yourself.
  - Timeouts, retries with backoff (on 429, 5xx and network errors), and clear errors for a bad key or an unknown model.
- **Annotation engine.**
  - Six annotation types: circle, rectangle, arrow, comment callout, highlight region and numbered marker.
  - Each annotation gets a numbered label and a comment callout, with collision-aware label placement.
  - Line widths and font sizes scale with the screenshot resolution.
  - Circles, boxes and highlights are drawn as **coloured pencil**: a hand-drawn loop (or a sketchy freehand outline) with pressure taper and paper grain, baked into the annotated PNG. The geometry is seeded from the box, so re-rendering gives the same stroke, and `frontend/lib/pencil.ts` / `extension/pencil.js` mirror `backend/annotation/pencil.py` exactly.
  - The original image is never modified.
- **Capture experience** (synchronised with the real pipeline: frame grabbed → AI inspecting → AI boxes arrive → report ready).
  - **In the agent app:** a floating, non-blocking capture card (Framer Motion) freezes the captured frame with a shutter flash, glowing brackets and a scan beam. A grid and scanner run while the AI inspects. A coloured-pencil stylus then traces each AI-detected element at its real coordinates, a comment callout with your instruction springs in beside it, and the final baked screenshot is revealed and delivered to the chat.
  - **On the shared tab (extension 1.6.0):** a frozen still of the tab, glowing selection, flash, brackets and scan beam, then the snip flies into the assistant while the AI inspects. When the AI's boxes arrive, a frozen copy of the screenshot covers the tab (click-through) and the stylus draws on it at the element's real position, the callout pops in, the final screenshot is revealed and flies into the chat. With the extension, the app's card doesn't repeat the stylus; without it (or if the tab isn't on screen) the stylus plays in the card/bubble instead. A web page can't draw over another site's tab, so this part needs the extension; nothing is ever drawn into the site itself.
  - Loading, inspecting, marking, success and error states; `prefers-reduced-motion` skips the motion.
- **Screenshot in the conversation.**
  - After each capture, the annotated screenshot appears in the chat (in the app and in the on-page panel) next to what you said and each annotation's comment.
  - The pencil stroke is traced over the captured frame first, then the baked copy fades in.
  - **Preview** opens a full-size view (with an original/annotated toggle); **Download** saves the PNG.
- **Annotation editor** (HTML canvas):
  - select, move, resize (8 handles), draw new boxes, nudge with the arrow keys and delete;
  - edit each annotation's comment, type and colour;
  - accept AI suggestions;
  - add more annotations by voice to the same screenshot.
- **Reports.**
  - Dashboard with stats and recent reports.
  - Report history with search, drafts and pagination.
  - Detail page with the original and annotated screenshots, transcription, requested change, elements, coordinates and confidence.
  - Downloads for both PNGs and a JSON export.
- **Security.**
  - Secrets come from environment variables, and every input is validated with Pydantic.
  - Upload checks:
    - files are size-limited and their type is detected from their contents (magic bytes), not the extension;
    - a decompression-bomb guard rejects oversized images;
    - every image must decode in both Pillow and OpenCV, and is re-encoded to a clean PNG.
  - Files are stored under server-generated UUID names, with path-traversal guards.
  - CORS and a WebSocket origin check, plus bounded audio queues.
  - Screenshots go to the cloud only after you opt in (`REQUIRE_CLOUD_CONSENT`).

## Requirements

- Windows 10/11, macOS or Linux. Only a CPU is needed; no GPU.
- **Python 3.12**
- **Node.js 20+** (tested with Node 24)
- Desktop Chrome or Edge (recommended), or Firefox. Tab sharing works best in Chromium browsers.
- About 1 GB of disk space for the Python packages and models.

## Setup on Windows (PowerShell)

### 1. Backend

```powershell
cd voice-visual-agent\backend

# Python 3.12 virtual environment. Either use the py launcher:
py -3.12 -m venv .venv
# ...or, if Python 3.12 is not installed, let uv provide it:
#   pip install uv ; uv python install 3.12 ; uv venv --python 3.12 .venv

.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
# optional local OCR fallback (large download):
# .\.venv\Scripts\python.exe -m pip install -r requirements-ocr.txt
```

If PowerShell blocks scripts, you don't need to activate the venv; the commands above call `python.exe` directly.

### 2. Configure

```powershell
cd ..                      # project root
Copy-Item .env.example .env
notepad .env               # set GEMINI_API_KEY and GEMINI_MODEL
```

**Getting a Gemini API key (free tier):**

1. Go to <https://aistudio.google.com/apikey> and sign in with a Google account.
2. Click **Create API key** and copy it into `GEMINI_API_KEY=` in `.env`.
3. Set `GEMINI_MODEL` to a multimodal model your key can use. Model names change over time, so check the model list in AI Studio.
4. To confirm the model is reachable, open <http://localhost:8000/api/health?deep=1> once the backend is running.

> Free-tier requests may be used by Google to improve its products. Don't enable cloud vision for confidential screens. Instead, leave the consent toggle off and annotate manually, or use the OCR provider (`VISION_PROVIDER=ocr`).

### 3. Frontend

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local   # NEXT_PUBLIC_BACKEND_URL=http://localhost:8000
```

### 4. Run (two terminals)

```powershell
# terminal 1 — from the project root
.\start-backend.ps1        # or: cd backend; .\.venv\Scripts\python.exe -m uvicorn main:app --port 8000

# terminal 2 — from the project root
.\start-frontend.ps1       # or: cd frontend; npm run dev
```

Open <http://localhost:3000>.

On first start, the backend downloads the Whisper model (about 150 MB for `base`) and the openWakeWord models (a few MB). The UI shows "Loading local speech models…" until they are ready, and readiness is also reported at <http://localhost:8000/api/health>.

macOS/Linux: the same steps, using `python3.12 -m venv .venv`, `source .venv/bin/activate` and `uvicorn main:app --port 8000`.

### Database: remote PostgreSQL over SSH (current setup)

The app stores reports in PostgreSQL 16 on the team server and reaches it through an SSH tunnel that the backend opens by itself on startup. All settings are in `.env`:

- `DATABASE_URL=postgresql+psycopg://whisper:…@127.0.0.1:15432/voice_visual`
- `SSH_TUNNEL_HOST`, `SSH_TUNNEL_USER` and `SSH_TUNNEL_PASSWORD`. Leave the password blank to use SSH keys instead.
- `SSH_TUNNEL_REMOTE_DB_HOST` and `SSH_TUNNEL_REMOTE_DB_PORT`: where PostgreSQL listens *on the server*.
- `SSH_TUNNEL_LOCAL_PORT`: the local end of the tunnel.

The server's SSH host key is pinned on the first connection, in `storage/ssh_known_hosts`. Tables are created automatically on startup.

To use a local database instead, delete the `SSH_TUNNEL_HOST` value and point `DATABASE_URL` at it, or leave `DATABASE_URL` blank to use SQLite. `backend/sql/create_database.sql` contains the one-time SQL for creating the role and database.

**To browse the data in DBeaver**, add a PostgreSQL connection:

- **Main tab:** host `localhost`, port `5432`, database `voice_visual`, user `whisper`, with the password from `DATABASE_URL`.
- **SSH tab:** enable *Use SSH Tunnel*, host = your `SSH_TUNNEL_HOST`, port `22`, user = your `SSH_TUNNEL_USER`, authentication *Password* (or key).

### 5. On-page agent logo (browser extension, one-time install)

A web page can't draw on top of another site's tab, so the agent logo that sits beside the page you are capturing comes from a small extension in `extension/`.

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `voice-visual-agent/extension` folder.

The logo appears docked on the right edge of every page while the agent is running, and you can drag it to move it. It shows:

- green rings while it is listening for "Hey Visual";
- red pulsing while it records your instruction;
- a spinner while it transcribes and finds the element;
- your transcript and the result ("Marked 1 element ✓").

The logo hides itself at the moment the screenshot is taken, so it never appears in your reports. Once the frame has been grabbed, it plays a Snipping-Tool-style capture animation (dim, selection, shutter flash) on its own overlay layer above the tab; the page itself is never modified, and the overlay hides again whenever a new frame is about to be grabbed. It is read-only: it receives status from `ws://localhost:8000/ws/status`, and it never captures audio or touches the page's content. After changing the extension's code, click its reload ↻ button on the extensions page.

### Talking with the agent (Groq)

With a Groq key in `.env` (`groq_api=` or `GROQ_API_KEY=`), a conversation works like this:

- **Your instruction** is transcribed by Groq `whisper-large-v3-turbo`. This takes about 0.4–0.9 s, and only the speech *after* the local wake word is sent. If Groq fails, the local faster-whisper model takes over.
- **The agent replies out loud.** For example: *"Done. I circled the Login button and added your comment. Should I save the report, or is there anything else?"*
- **It then listens for your answer for 6 seconds, with no wake word needed.** You can answer:
  - "yes, save it" to save;
  - "also highlight the footer" to add another annotation;
  - "no thanks" to keep the draft;
  - "cancel" to discard it.
- **Spoken replies** use Groq's Orpheus voice once the model's terms are accepted in the Groq console (<https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english>). Until then, the browser's built-in voice is used automatically.
- **The microphone is ignored while the agent speaks**, so it never hears itself.
- **The wake word plays a short chime.**
- **Turning it off:** use the **Voice replies** toggle in the agent panel.

## Using it

1. Click **Start agent**.
2. Pick the **browser tab** to share, then allow the microphone.
   - The tab picker opens first, because browsers only allow screen sharing directly from a click.
   - If you cancel it, use **Share tab** later.
3. Turn on **Allow sending screenshots to Google Gemini** if you want AI element detection.
4. Say **"Hey Visual"** (or "Hey Jarvis"), wait for the status to change to *Recording*, and give your instruction. A short pause ends it.
   - You can also say everything in one breath: *"Hey Visual, capture this screen and circle the login button, it should be green."*
5. Review the draft:
   - drag boxes to move or resize them, or draw new ones;
   - edit comments;
   - accept suggestions.
6. To finish, say **"Hey Visual … save this report"** or click **Save report**. You can discard the draft instead by voice ("cancel") or with **Discard**.
7. Open **Report history** to download the original PNG, the annotated PNG and the JSON report.

Example commands:

- "This button should be green."
- "Circle the login button."
- "This input field is too small."
- "The heading should be bigger."
- "Highlight this section."
- "This component has incorrect spacing."
- "Add a comment here saying this section is broken."
- "Save this report."
- "Cancel."

When a draft is open, annotation commands add to the same screenshot. Say "capture" to take a new screenshot.

### Training a real "Hey Visual" openWakeWord model (optional)

The transcript engine already recognises "Hey Visual" with no training. To also use a neural detector for it:

1. Train a model with the openWakeWord automatic training notebook (<https://github.com/dscripka/openWakeWord#training-new-models>). It generates synthetic speech for the phrase.
2. Download the `.onnx` file and set `WAKE_WORD_MODELS=hey_jarvis,C:/models/hey_visual.onnx`.
3. To use only the neural engine, set `WAKE_WORD_ENGINES=openwakeword`.

## API

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/reports` | Create a report from an uploaded screenshot plus annotations (multipart form) |
| `GET` | `/api/reports?status=saved\|draft\|all&q=&limit=&offset=` | List reports |
| `GET` | `/api/reports/stats` | Dashboard counters |
| `GET` | `/api/reports/{id}` | Report details |
| `PUT` | `/api/reports/{id}` | Edit the title or annotations, and save (`status: "saved"`). Re-renders the annotated image. |
| `DELETE` | `/api/reports/{id}` | Delete a report and its files |
| `GET` | `/api/reports/{id}/original` · `/annotated` | PNGs (add `?download=1` to download) |
| `GET` | `/api/reports/{id}/export` | JSON bug report |
| `POST` | `/api/agent/sessions/{session_id}/screenshots` | Browser uploads a requested screenshot (`request_id`) |
| `GET` | `/api/health[?deep=1]` | Model readiness and vision provider status |
| `WS` | `/ws/agent` | Real-time agent protocol |

Interactive API docs are at <http://localhost:8000/docs>.

**WebSocket protocol.** Binary frames carry 16 kHz mono PCM16 audio. Text frames are JSON events, discriminated by `type` and validated against Pydantic schemas in `backend/realtime/events.py`, with TypeScript mirrors in `frontend/lib/types.ts`.

- Client → server: `session.start`, `session.update`, `record.start`, `record.stop`, `command.text`, `capture.manual`, `screenshot.unavailable`, `draft.attach`, `report.saving`, `report.saved`, `report.save_failed`, `draft.discarded`, `agent.cancel`, `ping`.
- Server → client: `session.ready`, `agent.state`, `wake.detected`, `vad.speech`, `recording.started`, `recording.ended`, `transcription.result`, `command.parsed`, `screenshot.request`, `draft.ready`, `draft.discarded`, `report.save_requested`, `notice`, `error`, `pong`.

Screenshots are uploaded over HTTP rather than the socket because full-resolution PNGs can be several MB. Each upload must match a pending `request_id` issued for that instruction.

## Project layout

```
backend/
  main.py                 FastAPI app, lifespan, health
  config.py               env-driven settings (pydantic-settings)
  database.py             SQLAlchemy engine (SQLite default, any SQLAlchemy URL)
  agent/session.py        per-connection state machine (the whole pipeline)
  agent/runtime.py        background model loading + readiness
  audio/                  wake_word.py · vad.py (streaming Silero) · transcription.py
  intelligence/           command_parser.py · schemas.py · vision_provider.py · gemini_provider.py · ocr_provider.py
  capture/                image_processor.py (validation/normalisation)
  annotation/             renderer.py · shapes.py · callouts.py
  reports/                models.py · schemas.py · manager.py · routes.py
  realtime/               agent_socket.py (WS + screenshot upload) · events.py (event schemas)
  storage/                local_storage.py (StorageBackend abstraction)
  tests/                  pytest suite
frontend/
  app/                    dashboard, reports, reports/[id]
  components/             VoiceAgent, ScreenCapture, ScreenshotPreview, AnnotationCanvas, AnnotationEditor, DraftPanel, AgentStatus, ReportCard …
  hooks/                  useMicrophone, useScreenCapture, useWakeWord, useVoiceAgent
  services/               api.ts, websocket.ts
  public/worklets/        pcm-recorder.worklet.js (resampling to 16 kHz PCM16)
storage/                  SQLite DB, screenshots, downloaded models (git-ignored)
```

The spec's `backend/websocket/` package is named `realtime/` here. A top-level package called `websocket` would shadow the `websocket-client` library that many tools install.

## Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest tests -q
cd ..\frontend
npm run typecheck
npm run build
```

The backend suite covers:

- parsing of all the specification's example commands;
- coordinate scaling and validation;
- Gemini response handling, including success, low-confidence/ambiguous, not-found and invalid boxes (the SDK call is stubbed);
- consent gating;
- rendering of all six annotation types;
- image validation;
- report CRUD and exports;
- WebSocket event validation.

## Extending

- **Local VLM (e.g. Qwen2.5-VL):**
  1. Add `intelligence/qwen_provider.py`, implementing `VisionProvider.locate()`. For example, it could call a local OpenAI-compatible server and convert its boxes with `normalised_to_bbox`/`validate_bbox`.
  2. Register it in `vision_provider._build_provider`.
  3. Set `VISION_PROVIDER=qwen` and `is_cloud = False`, so no consent is required.
- **PostgreSQL:** set `DATABASE_URL`, and use Alembic migrations instead of `create_all`.
- **S3-compatible storage:** implement `StorageBackend` (for example with boto3) and return it from `get_storage()`. Database rows store storage keys, not file paths.

## Limitations and trade-offs

- **Wake word.** openWakeWord has no pretrained "Hey Visual" model.
  - "Hey Visual" is detected by local Whisper keyword spotting. That adds about 0.3–0.7 s of latency and runs Whisper on every short speech segment while the agent is idle.
  - The neural engine uses `hey_jarvis` until you train a custom model.
- **Accuracy depends on the model.**
  - The default `base` Whisper model is fast on CPU (about 0.6 s for a 5 s command). It is less accurate for accents and Hinglish; `WHISPER_MODEL=small` is more accurate but slower.
  - Element localisation quality depends on the Gemini model you choose. That is why low-confidence results are only shown as suggestions.
- **Browser limits.**
  - Sharing must be started by a click, and the browser shows its own "sharing" indicator.
  - Cursor position inside the shared tab isn't available to the page. With `cursor: "always"`, the pointer is visible in the frame, and Gemini is told to use it for "this"/"here".
  - Firefox has no `ImageCapture`, so frames are taken from a `<video>` element instead (same resolution).
- **Single-user, local deployment.** There is no authentication. Run the backend on `127.0.0.1`, as the scripts do. If you expose it on a network, add auth and HTTPS (browsers require HTTPS for mic and screen capture anywhere except `localhost`).
- **Database migrations.** Tables are created at startup with `create_all`. Add Alembic before changing the schema in production.
- **OCR fallback.** It is optional, it can only find elements that have visible text labels, and its PaddleOCR install is large.
