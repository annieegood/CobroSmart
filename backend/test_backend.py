"""Automated tests for CobroSmart SQLite backend and API Key authentication."""

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from types import SimpleNamespace
from unittest.mock import patch

import db
import rag
import server


class CobroSmartBackendTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        cls.tmp_db.close()
        db.DB_PATH = cls.tmp_db.name
        db.init_db(cls.tmp_db.name)

        server.API_KEY = "test-secret-api-key-123"
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.CobroSmartHandler)
        cls.port = cls.httpd.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        if os.path.exists(cls.tmp_db.name):
            os.remove(cls.tmp_db.name)

    def _request(self, method: str, path: str, data: dict | None = None, api_key: str | None = None):
        headers = {"Content-Type": "application/json"}
        if api_key is not None:
            headers["X-Pey-Api-Key"] = api_key
        body = json.dumps(data).encode("utf-8") if data is not None else None
        req = urllib.request.Request(
            f"{self.base_url}{path}", data=body, headers=headers, method=method
        )
        try:
            with urllib.request.urlopen(req) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))

    def test_01_health_and_static_frontend(self):
        status, body = self._request("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertEqual(body["status"], "ok")
        self.assertTrue(body["apiKeyConfigured"])

        with urllib.request.urlopen(f"{self.base_url}/") as resp:
            self.assertEqual(resp.status, 200)
            html = resp.read().decode("utf-8")
            self.assertIn("CobroSmart", html)

    def test_02_api_key_rejected_when_missing_or_invalid(self):
        status, _ = self._request(
            "POST", "/api/pagos/crear-qr", {"monto": 100, "concepto": "Test"}
        )
        self.assertEqual(status, 401)

        status, _ = self._request(
            "POST",
            "/api/pagos/crear-qr",
            {"monto": 100, "concepto": "Test"},
            api_key="wrong-key",
        )
        self.assertEqual(status, 401)

    def test_03_full_codi_payment_flow_with_sqlite(self):
        # 1. Create QR
        status, created = self._request(
            "POST",
            "/api/pagos/crear-qr",
            {"monto": 150.50, "concepto": "Café y pan"},
            api_key="test-secret-api-key-123",
        )
        self.assertEqual(status, 201)
        tx_id = created["txId"]
        self.assertTrue(tx_id.startswith("CODI-"))
        self.assertFalse(created["pagado"])

        # 2. Check status (pending)
        status, state = self._request("GET", f"/api/pagos/estado/{tx_id}")
        self.assertEqual(status, 200)
        self.assertFalse(state["pagado"])

        # 3. Confirm payment
        status, confirmed = self._request(
            "POST",
            f"/api/pagos/confirmar/{tx_id}",
            {},
            api_key="test-secret-api-key-123",
        )
        self.assertEqual(status, 200)
        self.assertTrue(confirmed["pagado"])

        # 4. Check status (paid)
        status, state_after = self._request("GET", f"/api/pagos/estado/{tx_id}")
        self.assertEqual(status, 200)
        self.assertTrue(state_after["pagado"])

        # 5. List transactions
        status, txs = self._request("GET", "/api/pagos")
        self.assertEqual(status, 200)
        self.assertEqual(len(txs["transactions"]), 1)
        self.assertEqual(txs["transactions"][0]["txId"], tx_id)

    def test_04_products_and_ai_insights(self):
        status, prod = self._request(
            "POST",
            "/api/productos",
            {"nombre": "Latte", "precio": 65.0, "categoria": "Bebidas", "stock": 20},
            api_key="test-secret-api-key-123",
        )
        self.assertEqual(status, 201)
        self.assertEqual(prod["nombre"], "Latte")

        status, prods = self._request("GET", "/api/productos")
        self.assertEqual(status, 200)
        self.assertEqual(len(prods["products"]), 1)

        status, insights = self._request("GET", "/api/ia/recomendaciones")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(insights["recommendations"]), 1)
        self.assertEqual(insights["mode"], "rag_local_bm25")
        self.assertGreaterEqual(len(insights["retrievedSources"]), 1)

    def test_05_rag_documents_and_byok_models_and_llm(self):
        # 1. Index a custom business document into SQLite RAG
        status, doc = self._request(
            "POST",
            "/api/rag/documentos",
            {
                "title": "Promo Martes 2x1",
                "category": "Promociones",
                "content": "Los martes hay 2x1 en café americano pagando con CoDi.",
            },
        )
        self.assertEqual(status, 201)
        self.assertEqual(doc["title"], "Promo Martes 2x1")

        # 2. Query RAG locally (BM25) and verify retrieval hits the new doc
        status, local_rag = self._request(
            "POST",
            "/api/ia/recomendaciones",
            {"query": "martes 2x1 café americano"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(local_rag["mode"], "rag_local_bm25")
        titles = [s["title"] for s in local_rag["retrievedSources"]]
        self.assertIn("Promo Martes 2x1", titles)

        # 3. Mock OpenAI BYOK client for /api/ia/modelos and /api/ia/recomendaciones
        fake_models = SimpleNamespace(
            data=[
                SimpleNamespace(id="llama-3.3-70b-versatile", owned_by="groq"),
                SimpleNamespace(id="gpt-4o-mini", owned_by="openai"),
            ]
        )
        fake_completion = SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(
                        content=json.dumps(
                            {
                                "answer": "Promueve el 2x1 de los martes con QR CoDi en caja.",
                                "recommendations": [
                                    {
                                        "category": "Promociones",
                                        "title": "Impulsa martes 2x1",
                                        "detail": "Coloca el QR CoDi junto a la barra de café.",
                                    }
                                ],
                            }
                        )
                    )
                )
            ]
        )

        class FakeClient:
            class models:
                @staticmethod
                def list():
                    return fake_models

            class chat:
                class completions:
                    @staticmethod
                    def create(**kwargs):
                        return fake_completion

        with patch.object(rag, "create_byok_client", return_value=FakeClient()):
            status, models_res = self._request(
                "POST",
                "/api/ia/modelos",
                {"baseUrl": "https://api.groq.com/openai/v1", "apiKey": "gsk_test_123"},
            )
            self.assertEqual(status, 200)
            self.assertEqual(len(models_res["models"]), 2)
            self.assertEqual(models_res["models"][0]["id"], "gpt-4o-mini")

            status, byok_res = self._request(
                "POST",
                "/api/ia/recomendaciones",
                {
                    "query": "martes 2x1",
                    "baseUrl": "https://api.groq.com/openai/v1",
                    "apiKey": "gsk_test_123",
                    "model": "llama-3.3-70b-versatile",
                },
            )
            self.assertEqual(status, 200)
            self.assertEqual(byok_res["mode"], "rag_byok_llm")
            self.assertEqual(byok_res["model"], "llama-3.3-70b-versatile")
            self.assertEqual(byok_res["recommendations"][0]["title"], "Impulsa martes 2x1")


if __name__ == "__main__":
    unittest.main(verbosity=2)
