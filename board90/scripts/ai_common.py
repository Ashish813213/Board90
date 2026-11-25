"""Shared helpers for the content pipeline: .env loading and OpenAI calls (stdlib only)."""
import json
import os
import pathlib
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent          # board90/
WORKSPACE = ROOT.parent                                         # CBSEExamPrepClass10/
CONTENT = ROOT / "content"
CACHE = ROOT / "scripts" / ".cache"


def load_key() -> str:
    """Read the OpenAI key from env or from the .env files (tolerates odd key names / spacing)."""
    for name in ("OPENAI_API_KEY", "OPEN_API", "OPENAI_KEY"):
        if os.environ.get(name):
            return os.environ[name].strip()
    for env in (ROOT / ".env", WORKSPACE / ".env"):
        if env.exists():
            for line in env.read_text(encoding="utf-8").splitlines():
                if "=" not in line or line.strip().startswith("#"):
                    continue
                k, v = line.split("=", 1)
                if "OPEN" in k.upper():
                    return v.strip().strip('"').strip("'")
    raise SystemExit("No OpenAI key found (.env with OPENAI_API_KEY=...)")


MODEL = os.environ.get("BOARD90_MODEL", "gpt-5.4-mini")


def chat(messages, schema=None, max_tokens=60000, effort="low", retries=3):
    body = {"model": MODEL, "messages": messages, "max_completion_tokens": max_tokens,
            "reasoning_effort": effort}
    if schema:
        body["response_format"] = {"type": "json_schema",
                                   "json_schema": {"name": "out", "strict": True, "schema": schema}}
    data = json.dumps(body).encode()
    key = load_key()
    for attempt in range(retries):
        req = urllib.request.Request("https://api.openai.com/v1/chat/completions", data=data,
                                     headers={"Authorization": f"Bearer {key}",
                                              "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=900) as r:
                out = json.load(r)
            choice = out["choices"][0]
            txt = choice["message"].get("content") or ""
            if choice.get("finish_reason") == "length":
                raise RuntimeError("output truncated")
            return json.loads(txt) if schema else txt
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")[:500]
            if e.code in (429, 500, 502, 503) and attempt < retries - 1:
                time.sleep(10 * (attempt + 1))
                continue
            raise RuntimeError(f"HTTP {e.code}: {msg}")
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            if attempt < retries - 1:
                time.sleep(5)
                continue
            raise


def syllabus(subject):
    return json.loads((CONTENT / "syllabus" / f"{subject}.json").read_text(encoding="utf-8"))
