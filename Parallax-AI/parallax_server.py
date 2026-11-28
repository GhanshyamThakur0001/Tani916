#!/usr/bin/env python3
"""
PARALLAX AI - TELEMETRY BRIDGE & HTTP APPLICATION SERVER
Serves the Parallax Brand Perception & Telemetry Engine web application on http://localhost:8080
and exports structured OpenInference OpenTelemetry traces to Arize (otlp.arize.com:443).
"""

import os
import sys
import json
import logging
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)
logger = logging.getLogger("parallax.server")

# 1. Load Environment Variables from .env in the project directory
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))

def load_local_env():
    # Attempt python-dotenv first
    try:
        from dotenv import load_dotenv
        env_file = os.path.join(SCRIPT_DIR, ".env")
        if os.path.exists(env_file):
            load_dotenv(dotenv_path=env_file, override=True)
    except ImportError:
        pass

    # Fallback parser for standard .env
    env_file = os.path.join(SCRIPT_DIR, ".env")
    if os.path.exists(env_file):
        try:
            with open(env_file, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip("'").strip('"')
                    os.environ.setdefault(k, v)
        except Exception as e:
            logger.warning(f"Error reading .env file: {e}")

load_local_env()

ARIZE_SPACE_ID = os.getenv("ARIZE_SPACE_ID", "").strip()
ARIZE_API_KEY = os.getenv("ARIZE_API_KEY", "").strip()
ARIZE_PROJECT_NAME = os.getenv("ARIZE_PROJECT_NAME", "parallax-ai").strip()
PORT = int(os.getenv("PORT", "8080"))

# 2. Initialize Arize OpenTelemetry & OpenInference Semantic Conventions
from arize.otel import register
from opentelemetry import trace
from openinference.semconv.trace import SpanAttributes, OpenInferenceSpanKindValues

tracer_provider = None
tracer = None

try:
    if ARIZE_SPACE_ID and ARIZE_API_KEY:
        tracer_provider = register(
            space_id=ARIZE_SPACE_ID,
            api_key=ARIZE_API_KEY,
            project_name=ARIZE_PROJECT_NAME,
            log_to_console=False,
            verbose=True
        )
        tracer = trace.get_tracer("parallax.telemetry", tracer_provider=tracer_provider)
        logger.info(f"Arize OpenTelemetry successfully initialized for project: '{ARIZE_PROJECT_NAME}'")
    else:
        logger.warning("ARIZE_SPACE_ID or ARIZE_API_KEY not configured in .env. Tracing will run in stub mode.")
except Exception as e:
    logger.error(f"Failed to initialize Arize OpenTelemetry: {e}", exc_info=True)


def export_trace_payload(payload):
    """
    Receives JSON trace payload from Parallax frontend and exports
    a parent CHAIN span and child LLM spans to Arize.
    """
    if not tracer:
        logger.warning("Tracer not initialized; trace skipped.")
        return {"status": "skipped", "message": "Tracer not configured"}

    brand_name = payload.get("brand_name") or payload.get("brandName") or "Unknown Brand"
    tagline = payload.get("tagline") or payload.get("brandTagline") or ""
    grounding_mode = payload.get("grounding_mode") or payload.get("groundingMode") or "Local"
    
    # Match score
    match_score = payload.get("ai_match_score")
    if match_score is None:
        match_score = payload.get("aiMatchScore", 0)
    try:
        match_score = int(round(float(match_score)))
    except (ValueError, TypeError):
        match_score = 0

    # Pillar count
    pillar_count = payload.get("pillar_count")
    if pillar_count is None:
        pillars = payload.get("pillars", [])
        pillar_count = len(pillars) if pillars else 5
    try:
        pillar_count = int(pillar_count)
    except (ValueError, TypeError):
        pillar_count = 5

    # LLM calls array
    llm_calls = payload.get("llm_calls") or []
    if not llm_calls and payload.get("model_name"):
        llm_calls = [{
            "call_type": "gemini_audit_call" if "gemini" in str(payload.get("model_name")).lower() else "openai_audit_call",
            "model_name": payload.get("model_name"),
            "prompt": payload.get("prompt", f"Brand audit positioning evaluation for {brand_name}"),
            "output": payload.get("output", f"Match Score: {match_score}%"),
            "latency_ms": payload.get("latency_ms", 0),
            "source_count": payload.get("source_count", 0),
            "search_queries": payload.get("search_queries", [])
        }]

    # Parent CHAIN span: parallax_brand_audit
    with tracer.start_as_current_span("parallax_brand_audit") as parent_span:
        parent_span.set_attribute(SpanAttributes.OPENINFERENCE_SPAN_KIND, OpenInferenceSpanKindValues.CHAIN.value)
        parent_span.set_attribute("target.brand", brand_name)
        parent_span.set_attribute("target.tagline", tagline)
        parent_span.set_attribute("grounding.mode", grounding_mode)
        parent_span.set_attribute("match.score", match_score)
        parent_span.set_attribute("pillar.count", pillar_count)

        # OpenInference standard attributes
        parent_span.set_attribute(SpanAttributes.INPUT_VALUE, json.dumps({
            "brand_name": brand_name,
            "tagline": tagline,
            "grounding_mode": grounding_mode,
            "industry": payload.get("industry", ""),
            "competitor": payload.get("competitor_name", ""),
            "pillars": payload.get("pillars", [])
        }))
        parent_span.set_attribute(SpanAttributes.OUTPUT_VALUE, json.dumps({
            "brand_name": brand_name,
            "ai_match_score": match_score,
            "grounding_mode": grounding_mode,
            "pillar_count": pillar_count,
            "status": "completed"
        }))

        if payload.get("industry"):
            parent_span.set_attribute("brand.industry", payload["industry"])
        if payload.get("competitor_name"):
            parent_span.set_attribute("brand.competitor", payload["competitor_name"])

        # Child LLM spans: gemini_audit_call, openai_audit_call, etc.
        for call in llm_calls:
            call_type = call.get("call_type")
            model_name = call.get("model_name") or "gemini-2.5-flash"

            if not call_type:
                if "gemini" in str(model_name).lower():
                    call_type = "gemini_audit_call"
                elif "gpt" in str(model_name).lower() or "openai" in str(model_name).lower():
                    call_type = "openai_audit_call"
                else:
                    call_type = "llm_audit_call"

            with tracer.start_as_current_span(call_type) as child_span:
                child_span.set_attribute(SpanAttributes.OPENINFERENCE_SPAN_KIND, OpenInferenceSpanKindValues.LLM.value)
                child_span.set_attribute(SpanAttributes.LLM_MODEL_NAME, str(model_name))

                # Prompt (input.value)
                p_val = call.get("prompt", "")
                if not isinstance(p_val, str):
                    p_val = json.dumps(p_val)
                child_span.set_attribute(SpanAttributes.INPUT_VALUE, p_val)

                # Output (output.value)
                o_val = call.get("output", "")
                if not isinstance(o_val, str):
                    o_val = json.dumps(o_val)
                child_span.set_attribute(SpanAttributes.OUTPUT_VALUE, o_val)

                # Latency
                try:
                    lat = float(call.get("latency_ms", 0.0))
                except (ValueError, TypeError):
                    lat = 0.0
                child_span.set_attribute("latency_ms", lat)
                child_span.set_attribute("llm.latency_ms", lat)

                # Verified web sources count
                try:
                    src_cnt = int(call.get("source_count", 0))
                except (ValueError, TypeError):
                    src_cnt = 0
                child_span.set_attribute("verified_web_source_count", src_cnt)
                child_span.set_attribute("grounding.source_count", src_cnt)

                # Search queries if recorded
                queries = call.get("search_queries") or []
                if queries:
                    child_span.set_attribute("grounding.search_queries", json.dumps(queries))

    # Force flush batch processor to send spans to otlp.arize.com:443 immediately
    if tracer_provider:
        tracer_provider.force_flush()

    logger.info(f"[Arize OTel] Trace exported: brand='{brand_name}', score={match_score}%, mode={grounding_mode}, child_spans={len(llm_calls)}")

    return {
        "status": "success",
        "arize_project": ARIZE_PROJECT_NAME,
        "brand": brand_name,
        "grounding_mode": grounding_mode,
        "match_score": match_score,
        "spans_exported": 1 + len(llm_calls)
    }


class ParallaxHTTPRequestHandler(SimpleHTTPRequestHandler):
    """
    HTTP Request Handler serving Parallax static frontend files and
    handling the /api/telemetry/trace endpoint.
    """
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=SCRIPT_DIR, **kwargs)

    def log_message(self, format, *args):
        # Override to format cleanly with server logger
        logger.info(f"{self.command} {self.path} - {args[1] if len(args) > 1 else ''}")

    def end_headers(self):
        # Always inject CORS headers to allow seamless client-side calls
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS, HEAD")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With")
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        super().end_headers()

    def do_OPTIONS(self):
        # Handle CORS preflight
        self.send_response(HTTPStatus.NO_CONTENT)
        self.end_headers()

    def do_POST(self):
        parsed_url = urlparse(self.path)
        if parsed_url.path == "/api/telemetry/trace":
            try:
                content_length = int(self.headers.get("Content-Length", 0))
                if content_length <= 0:
                    self._send_json({"error": "Empty body"}, status=HTTPStatus.BAD_REQUEST)
                    return

                body_bytes = self.rfile.read(content_length)
                payload = json.loads(body_bytes.decode("utf-8"))

                result = export_trace_payload(payload)
                self._send_json(result, status=HTTPStatus.OK)
            except Exception as e:
                logger.error(f"Error handling /api/telemetry/trace: {e}", exc_info=True)
                self._send_json({"error": str(e)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
        else:
            self._send_json({"error": "Not Found"}, status=HTTPStatus.NOT_FOUND)

    def do_GET(self):
        parsed_url = urlparse(self.path)

        # Health check endpoint
        if parsed_url.path == "/api/health":
            self._send_json({
                "status": "ok",
                "service": "parallax-telemetry-server",
                "arize_project": ARIZE_PROJECT_NAME,
                "arize_space_id_configured": bool(ARIZE_SPACE_ID),
                "arize_endpoint": "otlp.arize.com:443",
                "port": PORT
            })
            return

        # Default route serves index.html
        if parsed_url.path in ("", "/"):
            self.path = "/index.html"

        return super().do_GET()

    def _send_json(self, data, status=HTTPStatus.OK):
        body = json.dumps(data, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def run_server():
    server_address = ("0.0.0.0", PORT)
    httpd = ThreadingHTTPServer(server_address, ParallaxHTTPRequestHandler)

    print("\n" + "=" * 64)
    print(" PARALLAX AI - TELEMETRY BRIDGE & WEB SERVER")
    print(f" Web UI:        http://localhost:{PORT}")
    print(f" Arize Project: {ARIZE_PROJECT_NAME}")
    print(f" Space ID:      {ARIZE_SPACE_ID[:8]}...{ARIZE_SPACE_ID[-4:] if len(ARIZE_SPACE_ID) > 12 else ''}")
    print(f" OTLP Endpoint: otlp.arize.com:443 (gRPC)")
    print(f" Trace API:     POST http://localhost:{PORT}/api/telemetry/trace")
    print(f" Static Dir:    {SCRIPT_DIR}")
    print("=" * 64 + "\n")

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n[Parallax Server] Shutting down gracefully...")
    finally:
        if tracer_provider:
            tracer_provider.force_flush()
        httpd.server_close()
        print("[Parallax Server] Stopped.")


if __name__ == "__main__":
    run_server()
