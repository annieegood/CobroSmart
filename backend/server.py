"""HTTP server for CobroSmart backend with SQLite persistence and API Key auth."""

import json
import mimetypes
import os
import random
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, urlparse

import db
import rag

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_api_key() -> str:
    """Load API_KEY from environment or .env files."""
    if os.environ.get("API_KEY"):
        return os.environ["API_KEY"].strip()

    candidate_envs = [
        os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"),
        os.path.join(BASE_DIR, ".env"),
        os.path.join(os.path.dirname(BASE_DIR), ".env"),
    ]
    for env_path in candidate_envs:
        if os.path.isfile(env_path):
            with open(env_path, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line.startswith("API_KEY="):
                        return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


API_KEY = load_api_key()


class CobroSmartHandler(BaseHTTPRequestHandler):
    """Request handler for CobroSmart API and static frontend."""

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type, X-Pey-Api-Key, X-OpenAI-Api-Key, X-OpenAI-Base-Url, X-OpenAI-Model",
        )

    def _send_json(self, status: int, payload: dict | list) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict | None:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError:
            return None

    def _require_api_key(self) -> bool:
        """Validate X-Pey-Api-Key header against configured API_KEY."""
        if not API_KEY:
            return True
        provided = self.headers.get("X-Pey-Api-Key", "").strip()
        if provided != API_KEY:
            self._send_json(
                401,
                {
                    "error": "API Key inválida o faltante",
                    "detail": "Envía el header X-Pey-Api-Key válido.",
                },
            )
            return False
        return True

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json(
                200,
                {
                    "status": "ok",
                    "service": "CobroSmart Backend",
                    "apiKeyConfigured": bool(API_KEY),
                },
            )
            return

        if path.startswith("/api/pagos/estado/"):
            tx_id = path.split("/api/pagos/estado/", 1)[1].strip("/")
            tx = db.get_transaction(tx_id)
            if not tx:
                self._send_json(404, {"error": "Transacción no encontrada"})
                return
            self._send_json(200, tx)
            return

        if path == "/api/pagos":
            self._send_json(200, {"transactions": db.list_transactions()})
            return

        if path == "/api/productos":
            self._send_json(200, {"products": db.list_products()})
            return

        if path == "/api/rag/documentos":
            self._send_json(200, {"documents": db.list_rag_documents()})
            return

        if path == "/api/ia/recomendaciones":
            result = rag.run_rag_insights(
                base_url=self.headers.get("X-OpenAI-Base-Url"),
                api_key=self.headers.get("X-OpenAI-Api-Key"),
                model=self.headers.get("X-OpenAI-Model"),
            )
            self._send_json(200, result)
            return

        # Serve static frontend files from BASE_DIR
        self._serve_static(path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/pagos/crear-qr":
            if not self._require_api_key():
                return
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "JSON inválido"})
                return

            try:
                monto = float(data.get("monto", 0))
            except (TypeError, ValueError):
                monto = 0.0

            if monto <= 0:
                self._send_json(400, {"error": "El monto debe ser mayor a 0"})
                return

            concepto = str(data.get("concepto") or "Cobro CoDi").strip()
            ref = f"CODI-{random.randint(1000, 9999)}"
            payload = quote(f"CODI|{ref}|{monto:.2f}")
            qr_url = (
                f"https://api.qrserver.com/v1/create-qr-code/?size=220x220&data={payload}"
            )
            tx = db.create_transaction(ref, ref, monto, concepto, qr_url)
            self._send_json(201, tx)
            return

        if path.startswith("/api/pagos/confirmar/"):
            if not self._require_api_key():
                return
            tx_id = path.split("/api/pagos/confirmar/", 1)[1].strip("/")
            updated = db.mark_transaction_paid(tx_id)
            if not updated:
                self._send_json(404, {"error": "Transacción no encontrada"})
                return
            self._send_json(200, {"ok": True, "txId": tx_id, "pagado": True})
            return

        if path == "/api/productos":
            if not self._require_api_key():
                return
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "JSON inválido"})
                return
            nombre = str(data.get("nombre", "")).strip()
            try:
                precio = float(data.get("precio", 0))
            except (TypeError, ValueError):
                precio = 0.0
            if not nombre or precio <= 0:
                self._send_json(400, {"error": "Nombre y precio válido requeridos"})
                return
            product = db.create_product(
                nombre=nombre,
                precio=precio,
                categoria=str(data.get("categoria", "General")),
                stock=int(data.get("stock", 0)),
            )
            self._send_json(201, product)
            return

        if path == "/api/ia/modelos":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "JSON inválido"})
                return
            api_key = str(data.get("apiKey") or self.headers.get("X-OpenAI-Api-Key") or "").strip()
            base_url = str(data.get("baseUrl") or self.headers.get("X-OpenAI-Base-Url") or "").strip()
            if not api_key and "localhost" not in base_url and "127.0.0.1" not in base_url:
                self._send_json(400, {"error": "Ingresa una API Key de OpenAI/proveedor BYOK."})
                return
            try:
                models = rag.list_provider_models(base_url, api_key or "ollama")
                self._send_json(200, {"models": models, "baseUrl": rag.normalize_base_url(base_url)})
            except Exception as exc:
                self._send_json(502, {"error": "No se pudieron listar los modelos del proveedor", "detail": str(exc)})
            return

        if path == "/api/ia/recomendaciones":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "JSON inválido"})
                return
            result = rag.run_rag_insights(
                query=str(data.get("query") or ""),
                base_url=data.get("baseUrl") or self.headers.get("X-OpenAI-Base-Url"),
                api_key=data.get("apiKey") or self.headers.get("X-OpenAI-Api-Key"),
                model=data.get("model") or self.headers.get("X-OpenAI-Model"),
            )
            self._send_json(200, result)
            return

        if path == "/api/rag/documentos":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "JSON inválido"})
                return
            title = str(data.get("title") or "").strip()
            content = str(data.get("content") or "").strip()
            category = str(data.get("category") or "Negocio").strip()
            if not title or not content:
                self._send_json(400, {"error": "Título y contenido son requeridos"})
                return
            doc = db.add_rag_document(title=title, content=content, category=category)
            self._send_json(201, doc)
            return

        self._send_json(404, {"error": "Endpoint no encontrado"})

    def _serve_static(self, path: str) -> None:
        if path == "/" or path == "":
            rel_path = "index.html"
        else:
            rel_path = path.lstrip("/")

        safe_path = os.path.normpath(os.path.join(BASE_DIR, rel_path))
        if not safe_path.startswith(BASE_DIR) or not os.path.isfile(safe_path):
            self._send_json(404, {"error": "Archivo no encontrado"})
            return

        ctype, _ = mimetypes.guess_type(safe_path)
        ctype = ctype or "application/octet-stream"
        with open(safe_path, "rb") as f:
            content = f.read()

        self.send_response(200)
        self._send_cors_headers()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def log_message(self, format: str, *args) -> None:
        """Keep server logs concise."""
        print(f"[CobroSmart] {self.address_string()} - {format % args}")


def run_server(host: str = "0.0.0.0", port: int = 8000) -> None:
    """Initialize SQLite DB and start HTTP server."""
    db.init_db()
    server = ThreadingHTTPServer((host, port), CobroSmartHandler)
    print(f"CobroSmart Backend escuchando en http://{host}:{port}")
    print(f"Base de datos SQLite: {db.DB_PATH}")
    print(f"API Key configurada: {'Sí' if API_KEY else 'No (modo abierto)'}")
    server.serve_forever()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    run_server(port=port)
