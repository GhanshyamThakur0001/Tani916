# Parallax AI
### Autonomous Brand Perception & Telemetry Engine

Parallax AI is an autonomous brand perception and cognitive telemetry platform that audits, measures, and visualizes the alignment gap between what a brand intends to project and how the market/AI models perceive it in real time.

---

## Key Features

- **Zero-Scroll Frosted Command Center**: Single-viewport glassmorphic UI with quick brand presets (Apple, Nike, Nvidia, Tesla, Tata Motors, Shoolini University) and 5-pillar strategic input controls.
- **5-Pillar Strategic Alignment Matrix**: Quantitative comparison across five core brand pillars measuring Claim vs. AI Perception, calculating Delta gaps and risk categorizations.
- **Interactive What-If Score Simulator**: Real-time slider simulation allowing brand strategists to model score lifts and simulate marketing interventions before committing budgets.
- **Dual-Consensus & Live Web Grounding**: Combines Google Gemini and OpenAI models with live web search grounding citations to verify perception against real-world news and market sentiment.
- **Arize OpenTelemetry Tracing**: Deep observability instrumented with `arize-otel` and OpenInference semantic conventions, streaming spans (`parallax_brand_audit`, `gemini_audit_call`, `openai_audit_call`) to Arize AI.
- **Multi-Format Export**: One-click download of audit findings in PDF Executive Summary, CSV Data Table, and Raw JSON formats.

---

## Tech Stack

- **Frontend**: Pure HTML5, CSS3 (Glassmorphism & Flexbox/Grid), Vanilla JavaScript (ES6+), Canvas Radar/Polar Charts.
- **Telemetry Bridge & Server**: Python 3.11 (`parallax_server.py`), `arize-otel`, `openinference-semantic-conventions`, `opentelemetry-sdk`.
- **Node.js Server** (Alternative): Express 5, CORS, Google GenAI SDK.
- **Observability**: Arize AI (`otlp.arize.com:443`).

---

## Quick Start

### 1. Clone the Repository
```bash
git clone https://github.com/YOUR_USERNAME/parallax-ai.git
cd parallax-ai
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Edit `.env` to configure your API keys (optional for local simulated audits, required for live model consensus and Arize tracing):
```env
GEMINI_API_KEY=your_gemini_api_key_here
OPENAI_API_KEY=your_openai_api_key_here
ARIZE_SPACE_ID=your_arize_space_id_here
ARIZE_API_KEY=your_arize_api_key_here
ARIZE_PROJECT_NAME=parallax-ai
PORT=8080
```

### 3. Run the Application

#### Option A: Python Telemetry Server (Recommended with Arize Tracing)
Install Python dependencies:
```bash
pip install arize-otel openinference-semantic-conventions opentelemetry-sdk python-dotenv
```

Start the server:
```bash
python parallax_server.py
```
Open **`http://localhost:8080`** in your browser.

#### Option B: Standalone Web Browser
Open `index.html` directly in any modern web browser. Parallax includes built-in offline simulation mode, so it works out of the box even without backend servers.

---

## Project Structure

```text
├── index.html                     # Core application interface & client logic
├── parallax_server.py             # Python HTTP server & Arize OpenTelemetry bridge
├── server.js                      # Alternative Node.js Express backend
├── scoring_engine.js              # Mathematical scoring & delta calculation engine
├── framework_config.js            # Strategic pillar schemas & brand preset defaults
├── ai_agents.js                   # Client-side agent adapters (Gemini & OpenAI)
├── Futuristic Parallax AI Logo.png# Official high-resolution brand asset
├── parallax-logo.png              # Standard brand logo
├── .env.example                   # Template for environment variables
├── .gitignore                     # Git ignore rules for credentials & artifacts
└── README.md                      # Project documentation
```

---

## Security & Privacy

- All API keys and secrets stored in `.env` are ignored by `.gitignore` and are never committed to version control.
- In client-only mode, API keys are kept in your browser's local session and never stored on third-party servers.

---

## Author & Credits

Designed & Developed by **Ghanshyam Thakur**
