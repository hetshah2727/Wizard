# Wizard (Voice-to-Visual Agent)

Speak a UI bug, get an annotated screenshot and a structured bug report.

You share a browser tab, say **"Hey Wizard"**, then say something like *"Capture this screen and circle the login button. It should be green."* The agent then:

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
- **Wake word: "Hey Wizard".** Two local engines are available; the default is the transcript engine alone.
  - **Transcript spotting** (default): short speech segments are transcribed locally by Whisper and fuzzily matched against `WAKE_PHRASE` and its aliases. It needs no training, and you can say the wake phrase and the command in one breath. When the phrase starts with an address word ("hey", "hi", "okay"…), what was heard must start with one too, so ordinary speech like "the setup wizard" never wakes the agent.
  - **openWakeWord** neural models (optional). There is no pretrained "hey wizard" model, so this engine is off until you train one (see below).
  - **Soft voices.** Quiet microphone input is boosted (up to 4×, `INPUT_MAX_GAIN`) before wake-word and speech detection, and the wake threshold is `0.4`, so a lower-voiced "Hey Wizard" still wakes the agent. Loud speech is never changed, and background hiss doesn't raise the gain.
  - **Greeting on share.** When you start sharing a tab, Wizard says "Hey! Wizard this side. Tell me what you want me to mark." and then records your answer straight away, with no wake word, for up to 12 seconds (`SHARE_GREETING`, `SHARE_GREETING_REPLY_SECONDS`). If you say nothing, it goes back to waiting for "Hey Wizard".
  - **Accurate marks.** Every box from the AI is checked against the screenshot before it is drawn. The text on screen (for example "TOTAL INVOICED") and the real card and button edges are used to move a misplaced mark onto its element and to tighten a loose one (`VISION_REFINE`). Saying "redo the circles" or "they're in the wrong place" re-locates the marks on the current draft.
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
  - Circles, boxes and highlights are drawn as **coloured pencil**: a hand-drawn loop (or a sketchy freehand outline) with pressure taper and paper grain, baked into the annotated PNG. The geometry is seeded from the box, so re-rendering gives the same stroke, and `frontend/lib/pencil.ts` and `extension/pencil.js` mirror `backend/annotation/pencil.py` exactly, so the pencil on the tab draws the same stroke that is baked into the report.
  - The original image is never modified.
- **Capture experience** (synchronised with the real pipeline: frame grabbed → AI inspecting → AI boxes arrive → report ready).
  - **In the agent app:** a floating, non-blocking capture card (Framer Motion) freezes the captured frame with a shutter flash, glowing brackets and a scan beam. A grid and scanner run while the AI inspects. A coloured-pencil stylus then traces each AI-detected element at its real coordinates, a comment callout with your instruction springs in beside it, and the final baked screenshot is revealed and delivered to the chat.
  - **On the shared tab (Wizard pen extension):** when a report is ready, a coloured-pencil stylus appears on the tab you are sharing and draws each mark (circle, oval, box) right on the live page, at the element Wizard found, with your comment beside it. It is fully automatic: you only speak. The marks are pinned to the page (they stay put when you scroll) and clear when you save or discard, when a new screenshot is taken, or with Esc. They are drawn on a transparent, click-through layer; the site itself is never modified. See [Wizard pen](#5-wizard-pen-the-pencil-on-your-shared-tab-one-time-install).
  - **The agent ball (no install):** the ball floats above the tab you are testing in a browser-native Picture-in-Picture window (Chrome / Edge 116+). It shows the live state, your mic level and the conversation, plays the pencil marking on the captured screenshot (for everyone, no extension needed), then shows the marked screenshot; tap it to talk or save/discard the draft. It is a separate window, so it never appears in screenshots.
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

### Database: remote PostgreSQL over SSH (optional)

By default reports are stored in a local SQLite file (leave `DATABASE_URL` blank). Optionally, the app can store them in PostgreSQL on a server, reached through an SSH tunnel that the backend opens by itself on startup. All settings are in `.env`:

- `DATABASE_URL=postgresql+psycopg://whisper:…@127.0.0.1:15432/voice_visual`
- `SSH_TUNNEL_HOST`, `SSH_TUNNEL_USER` and `SSH_TUNNEL_PASSWORD`. Leave the password blank to use SSH keys instead.
- `SSH_TUNNEL_REMOTE_DB_HOST` and `SSH_TUNNEL_REMOTE_DB_PORT`: where PostgreSQL listens *on the server*.
- `SSH_TUNNEL_LOCAL_PORT`: the local end of the tunnel.

The server's SSH host key is pinned on the first connection, in `storage/ssh_known_hosts`. Tables are created automatically on startup.

To use a local database instead, delete the `SSH_TUNNEL_HOST` value and point `DATABASE_URL` at it, or leave `DATABASE_URL` blank to use SQLite. `backend/sql/create_database.sql` contains the one-time SQL for creating the role and database.

**To browse the data in DBeaver**, add a PostgreSQL connection:

- **Main tab:** host `localhost`, port `5432`, database `voice_visual`, user `whisper`, with the password from `DATABASE_URL`.
- **SSH tab:** enable *Use SSH Tunnel*, host = your `SSH_TUNNEL_HOST`, port `22`, user = your `SSH_TUNNEL_USER`, authentication *Password* (or key).

### 5. Wizard pen: the pencil on your shared tab (one-time install)

The pencil always plays inside the agent ball, so marking works for everyone with nothing installed. To also see it draw **on the tab you share**, add the **Wizard pen**, a small Chrome extension in [`extension/`](extension/): a web page is not allowed to draw on another website's tab, so this part needs it. Both play at the same time. You install it once. After that it is fully automatic: you say the bug, and the pencil appears on the shared tab and draws the mark.

**Install (Chrome or Edge, about 30 seconds)**

1. Get the extension folder, either way:
   - **From the app:** start the frontend, open <http://localhost:3000/dashboard>, and in *Start a session* → **Add the Wizard pen** click **Download**. Unzip `wizard-pen.zip` into a folder you will keep (it contains a `wizard-pen` folder).
   - **From this repo:** use the [`extension/`](extension/) folder directly.
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Turn on **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the `wizard-pen` folder (or `voice-visual-agent/extension`).
5. Optional: click the puzzle-piece icon in the toolbar and **pin** *Wizard pen* so its icon is always visible.

Don't delete or move that folder afterwards: Chrome loads the extension from it.

**Check that it works**

- Click the Wizard pen icon: *Wizard* should say **Connected** (the backend must be running).
- In the app, step 1 *Wizard pen* shows **✓ Installed** and the version.
- Settings → *System status* → *Wizard pen* shows the version and *connected*.

**Wizard address.** The download uses the app's configured backend. On Vercel, **Open Wizard** opens the hosted dashboard. The extension folder in the repo defaults to `http://localhost:8000`. If your Wizard requires a password, open the pen's popup → **Wizard address**, enter your Wizard sign-in password as the **Access key**, and click **Save**. You can also change the backend address there.

**What it does, and what it doesn't**

- When Wizard finishes a bug report, the pen draws each mark (circle, oval, box) with an animated coloured pencil on the live page and shows your comment beside it. A small chip at the top says *"Wizard marked 1 element · shown in the ball"*; its ✕ (or Esc) clears the marks.
- Marks are pinned to the page, so they stay on their element when you scroll. They clear when the report is saved or discarded, and right before the next screenshot, so old marks never end up in a new report.
- It only draws on the tab that is visible while you share; other tabs stay untouched.
- It is read-only: it only receives Wizard's status from your local backend (`/ws/status`). It never captures audio, never reads or changes the page's content, and sends nothing anywhere.
- Permissions it asks for: *read and change data on all websites* (needed to place the drawing layer on whichever tab you share), *tabs* and *scripting* (to add the pen to tabs that were already open), *storage* (the backend address), *alarms* (to reconnect when the backend restarts).

**Update / remove**

- **Update:** replace the folder's files with the new ones (download again from the app, or `git pull`) and click the reload ↻ button on the Wizard pen card in `chrome://extensions`. The app tells you when the pen is out of date.
- **Remove:** click **Remove** on the Wizard pen card in `chrome://extensions`.

**If the pencil doesn't appear**

- The popup says *Not reachable*. Check the backend address and access key under **Wizard address**. If you run Wizard locally, make sure the backend is running (`.\start-backend.ps1`).
- The tab was open before you installed the pen: click the pen icon → **Add pen to this tab**, or reload the page.
- Some pages can't run extensions at all (`chrome://` pages, the Chrome Web Store). Marks still appear in the ball and the report.
- The pen draws only when the screenshot matches the tab's visible area. If you shared a whole window or screen instead of a **tab**, the marks are shown in the ball only.

### 6. The agent ball over your tab (no install)

When you click **Start session**, Wizard asks you (out loud) to pick the tab to present, opens the tab picker, and floats its ball in a small always-on-top Picture-in-Picture window over that tab. If the browser doesn't let both open from one click, use **Float over my tab** in the session panel.

- Needs Chrome or Edge 116+ on desktop (Document Picture-in-Picture). Other browsers still work, without the floating ball.
- The ball shows green rings while listening for "Hey Wizard", reacts to your voice while recording, spins while it works, plays the pencil marking on the captured screenshot (with or without the Wizard pen), and shows the conversation and each marked screenshot. Tap it to talk; **Save report** / ✕ act on the draft.
- After marking, Wizard asks *"Should I save the report, or is there anything else?"* and listens without the wake word: say *"yes"* to save, *"no"* or *"don't save it"* to keep it as a draft, *"discard it"* to delete it, or describe another change.
- It is its own window, so it is never in your screenshots. If you present through a meeting app, share your **entire screen** for viewers to see the ball.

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

0. One time: install the [Wizard pen](#5-wizard-pen-the-pencil-on-your-shared-tab-one-time-install) so the pencil can mark bugs on the shared tab.
1. Click **Start session**. Wizard asks you to select the tab you want to present.
2. Pick the **browser tab** to share, then allow the microphone.
   - The tab picker opens first, because browsers only allow screen sharing directly from a click.
   - If you cancel it, use **Share tab** later.
3. Turn on **Allow sending screenshots to Google Gemini** if you want AI element detection.
4. Say **"Hey Wizard"**, wait for the status to change to *Recording*, and give your instruction. A short pause ends it.
   - You can also say everything in one breath: *"Hey Wizard, capture this screen and circle the login button, it should be green."*
5. Review the draft:
   - drag boxes to move or resize them, or draw new ones;
   - edit comments;
   - accept suggestions.
6. To finish, say **"Hey Wizard … save this report"** or click **Save report**. You can discard the draft instead by voice ("cancel") or with **Discard**.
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

### Training a real "Hey Wizard" openWakeWord model (optional)

The transcript engine already recognises "Hey Wizard" with no training. To also use a neural detector for it:

1. Train a model with the openWakeWord automatic training notebook (<https://github.com/dscripka/openWakeWord#training-new-models>). It generates synthetic speech for the phrase.
2. Download the `.onnx` file and set `WAKE_WORD_MODELS=C:/models/hey_wizard.onnx` and `WAKE_WORD_ENGINES=openwakeword,transcript`.
3. To use only the neural engine, set `WAKE_WORD_ENGINES=openwakeword`.

## Deploy for free (Hugging Face + Vercel + Neon)

Three free services, no credit card, about 30 minutes, all in the browser:

| Part | Runs on | Free plan gives |
|---|---|---|
| Backend (speech, AI, API) | **Hugging Face Space** (Docker) | 2 CPUs, 16 GB RAM, HTTPS |
| Website | **Vercel** | Next.js hosting, HTTPS, redeploys on every `git push` |
| Reports **and screenshots** | **Neon** Postgres | 0.5 GB (roughly 150–250 reports with screenshots) |

Good to know: the free Space **sleeps after about 2 days without use**. The first visit after that takes a minute or two while it wakes up (the app shows *Can't reach Wizard*; press **Retry**). Nothing is lost: everything is kept in Neon. Free-plan limits change from time to time.

### 1. Database: Neon (5 minutes)

1. Sign up at <https://neon.tech> (you can use your GitHub account).
2. **Create project**: any name (e.g. `wizard`), Postgres 16 or newer, the **region closest to you**.
3. On the project dashboard click **Connect** and copy the **connection string**. It looks like `postgresql://neondb_owner:…@ep-….neon.tech/neondb?sslmode=require`. Keep it for step 2.

### 2. Backend: Hugging Face Space (10 minutes + about 10 minutes of building)

1. Sign up at <https://huggingface.co/join>.
2. Go to <https://huggingface.co/new-space>:
   - **Space name:** `wizard-backend`
   - **SDK:** **Docker** → template **Blank**
   - **Hardware:** *CPU basic · free*
   - **Visibility:** **Public** (the app needs to reach it; your data stays protected by the password below)
   - Click **Create Space**.
3. Add the two files from this repo's [`deploy/huggingface/`](deploy/huggingface/) folder: on the Space page open **Files** → **Add file → Upload files**, upload [`Dockerfile`](deploy/huggingface/Dockerfile) and [`README.md`](deploy/huggingface/README.md) (replace the existing README), then **Commit**.
4. Open **Settings → Variables and secrets** and add:

   | Type | Name | Value |
   |---|---|---|
   | Secret | `DATABASE_URL` | the Neon connection string from step 1 |
   | Secret | `ACCESS_PASSWORD` | a password you choose: everyone who uses your Wizard needs it |
   | Secret | `GEMINI_API_KEY` | your key from <https://aistudio.google.com/apikey> (finds the element you describe) |
   | Secret | `GROQ_API_KEY` | your key from <https://console.groq.com/keys> (fast speech-to-text and voice) |
   | Variable | `GEMINI_MODEL` | `gemini-2.5-flash` |
   | Variable | `CORS_ORIGINS` | leave for now, you'll set it in step 4 |

5. The Space builds (status *Building*, about 10 minutes the first time) and then shows *Running*. Your backend address is `https://<your-hf-username>-wizard-backend.hf.space` (also under **⋯ → Embed this Space → Direct URL**). Check it: `https://<that address>/api/health` should show `"status":"ok"`.

### 3. Website: Vercel (5 minutes)

1. Sign up at <https://vercel.com/signup> **with your GitHub account**.
2. **Add New… → Project** → import the **Wizard** repository.
3. **Root Directory:** click **Edit** and choose **`frontend`**. The framework is detected as **Next.js**.
4. **Environment Variables:** add `NEXT_PUBLIC_BACKEND_URL` = your backend address from step 2 (e.g. `https://het-wizard-backend.hf.space`, no slash at the end).
5. Click **Deploy**. When it finishes you get your site's address, e.g. `https://wizard-xyz.vercel.app`.

If the build complains that it can't find `../extension`, open the project's **Settings → Build and Deployment → Root Directory** and turn on **Include files outside the root directory in the Build Step**, then redeploy.

### 4. Connect them

1. Back in the Space: **Settings → Variables and secrets** → set `CORS_ORIGINS` = your Vercel address (e.g. `https://wizard-xyz.vercel.app`, no slash at the end). The Space restarts by itself.
2. Open your Vercel address, enter your `ACCESS_PASSWORD`, and press **Start session**.
3. **Wizard pen** (optional, for the pencil on the shared tab): download it from the start screen, install it as in [step 5](#5-wizard-pen-the-pencil-on-your-shared-tab-one-time-install), and in its popup set **Wizard address** = your **backend** address (the `hf.space` one) and **Access key** = your password.

### Updating

- **Website:** every `git push` to GitHub redeploys Vercel automatically.
- **Backend:** in the Space, **Settings → Factory rebuild** (it downloads the latest code from GitHub).
- **Change the password:** edit the `ACCESS_PASSWORD` secret; everyone signs in again, and the Wizard pen needs the new key.

## Alternative: your own server (Oracle Cloud Always Free)

Wizard runs speech recognition on its own server, so it needs more than most free plans give (about 2 GB of RAM, WebSockets, HTTPS). Oracle Cloud's **Always Free** tier fits: an ARM server with up to 4 CPUs and 24 GB of RAM that stays on and keeps its disk. Everything below is free; Oracle asks for a card only to verify you (Always Free resources are not charged). Free-tier limits change from time to time, so check Oracle's page when you sign up.

**What you get:** one HTTPS address such as `https://wizard-129-146-10-20.sslip.io` (free, no domain to buy), the app and backend behind it, a login password, automatic restarts, and reports kept on the server's disk.

### 1. Create the server (in Oracle's website, about 10 minutes)

1. Sign up at <https://www.oracle.com/cloud/free/>. Pick a **home region** near you (it can't be changed later).
2. Open **Compute → Instances → Create instance**:
   - **Image:** *Canonical Ubuntu* **22.04** (not 24.04: the speech packages need Python 3.10).
   - **Shape:** *Ampere* → **VM.Standard.A1.Flex**, 2–4 OCPUs and 12–24 GB memory (marked *Always Free-eligible*).
   - **Networking:** keep *Assign a public IPv4 address* on.
   - **SSH keys:** *Generate a key pair for me* and **download the private key** (you need it to log in).
   - Click **Create**. If it says *Out of capacity*, try another *availability domain* or try again later; ARM capacity comes and goes. (The tiny *VM.Standard.E2.1.Micro* also works for testing; there, set `STT_PROVIDER=groq` and `WHISPER_MODEL=base` in `.env`.)
3. Open ports 80 and 443 in Oracle's network: on the instance page click the **subnet** → its **Security List** → **Add Ingress Rules**, twice: source `0.0.0.0/0`, protocol TCP, destination port `80`, then the same for `443`.
4. Note the instance's **Public IP address**.

### 2. Install Wizard (one command)

From your PC (PowerShell has `ssh` built in):

```powershell
ssh -i C:\path\to\ssh-key.key ubuntu@YOUR_PUBLIC_IP
```

Then, on the server:

```bash
git clone https://github.com/hetshah2727/Wizard.git ~/Wizard
cd ~/Wizard
bash deploy/oracle/setup.sh
```

The script ([`deploy/oracle/setup.sh`](deploy/oracle/setup.sh)) installs Python, Node.js and nginx, builds the backend and frontend, runs both as services that start on boot and restart if they crash, opens the server's firewall, and gets a free HTTPS certificate from Let's Encrypt. It asks for your **Gemini** and **Groq** API keys (both have free tiers; press Enter to skip one) and stores them only in `~/Wizard/.env` on the server. The first start downloads the speech models, which takes a few minutes.

At the end it prints your address and a generated **password**. Save the password: it protects your Wizard, because anyone with the address could otherwise use your API keys and see your reports.

To use your own domain instead, point its DNS **A record** at the server's IP and run `bash deploy/oracle/setup.sh your.domain you@example.com`.

### 3. Use it

1. Open the printed address in Chrome, enter the password, and press **Start session**.
2. Wizard pen: download it from the start screen (or `https://YOUR_ADDRESS/wizard-pen.zip`) and install it as in [step 5](#5-wizard-pen-the-pencil-on-your-shared-tab-one-time-install). In its popup → **Wizard address**, enter `https://YOUR_ADDRESS` and, as **Access key**, the same password, then **Save**.

### Keeping it running

- **Update** to the latest code on GitHub: `bash ~/Wizard/deploy/oracle/update.sh`
- **Logs:** `journalctl -u wizard-backend -f` (or `wizard-frontend`); **restart:** `sudo systemctl restart wizard-backend wizard-frontend`
- **Change the password:** edit `ACCESS_PASSWORD` in `~/Wizard/.env`, restart, and update the pen's access key.
- **Back up reports:** they live in `~/Wizard/storage` (SQLite database and screenshots); copy that folder, e.g. `scp -r -i key ubuntu@IP:~/Wizard/storage .`
- **Sign out** is in the app's Settings.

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
  components/             VoiceAgent, FloatingWizard (the agent ball), CaptureStage, ScreenCapture, ScreenshotPreview, AnnotationCanvas, AnnotationEditor, DraftPanel, AgentStatus, ReportCard …
  hooks/                  useMicrophone, useScreenCapture, useWakeWord, useVoiceAgent
  services/               api.ts, websocket.ts
  public/worklets/        pcm-recorder.worklet.js (resampling to 16 kHz PCM16)
  scripts/                pack-extension.mjs (zips extension/ into public/wizard-pen.zip before dev/build)
extension/                Wizard pen (Chrome MV3): draws the pencil marks on the shared tab
  background.js           relays Wizard's status feed (/ws/status) to the pen in each tab
  content.js              the pencil: animated stylus, marks and comments on a click-through layer
  pencil.js               hand-drawn stroke geometry (mirror of backend/annotation/pencil.py)
  popup.html / popup.js   status, "Add pen to this tab", backend address
deploy/huggingface/       Dockerfile + Space README for the backend on a free Hugging Face Space
deploy/oracle/            setup.sh (one-command server install) · update.sh · nginx + systemd templates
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

- **Wake word.** openWakeWord has no pretrained "Hey Wizard" model.
  - "Hey Wizard" is detected by local Whisper keyword spotting. That adds about 0.3–0.7 s of latency and runs Whisper on every short speech segment while the agent is idle.
- **Accuracy depends on the model.**
  - The default `base` Whisper model is fast on CPU (about 0.6 s for a 5 s command). It is less accurate for accents and Hinglish; `WHISPER_MODEL=small` is more accurate but slower.
  - Element localisation quality depends on the Gemini model you choose. That is why low-confidence results are only shown as suggestions.
- **Browser limits.**
  - Sharing must be started by a click, and the browser shows its own "sharing" indicator.
  - Cursor position inside the shared tab isn't available to the page. With `cursor: "always"`, the pointer is visible in the frame, and Gemini is told to use it for "this"/"here".
  - Firefox has no `ImageCapture`, so frames are taken from a `<video>` element instead (same resolution).
- **One shared password, no user accounts.** Locally there is no login. When deployed, `ACCESS_PASSWORD` protects the app, its API and WebSockets, and the Wizard pen's feed; everyone who has it sees the same reports. Always deploy with HTTPS (browsers require it for the microphone and screen capture anywhere except `localhost`); the [deploy guide](#deploy-for-free-hugging-face--vercel--neon) sets this up.
- **Database migrations.** Tables are created at startup with `create_all`. Add Alembic before changing the schema in production.
- **OCR fallback.** It is optional, it can only find elements that have visible text labels, and its PaddleOCR install is large.
