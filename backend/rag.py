"""RAG engine powered by rank_bm25, numpy, SQLite, and OpenAI-compatible BYOK."""

import json
import re
import time
from typing import Any

import numpy as np
from openai import OpenAI
from rank_bm25 import BM25Okapi

import db

DEFAULT_BASE_URL = "https://api.openai.com/v1"
DEFAULT_MODEL = "gpt-4o-mini"


def _tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9áéíóúüñ]+", text.lower())


def normalize_base_url(base_url: str | None) -> str:
    url = (base_url or "").strip()
    return url.rstrip("/") if url else DEFAULT_BASE_URL


def create_byok_client(base_url: str | None, api_key: str) -> OpenAI:
    """Instantiate an OpenAI SDK client pointing to any OpenAI-compatible BYOK provider."""
    return OpenAI(
        api_key=api_key.strip(),
        base_url=normalize_base_url(base_url),
        timeout=25.0,
    )


def list_provider_models(base_url: str | None, api_key: str) -> list[dict[str, str]]:
    """Fetch available models dynamically from any OpenAI-compatible /models endpoint."""
    client = create_byok_client(base_url, api_key)
    resp = client.models.list()
    models = []
    for m in getattr(resp, "data", []):
        model_id = getattr(m, "id", None)
        if model_id:
            models.append(
                {
                    "id": model_id,
                    "ownedBy": getattr(m, "owned_by", "") or "",
                }
            )
    models.sort(key=lambda item: item["id"].lower())
    return models


def build_corpus(db_path: str | None = None) -> tuple[list[dict[str, str]], dict[str, Any]]:
    """Build RAG documents from SQLite transactions, products, and knowledge docs."""
    txs = db.list_transactions(limit=100, db_path=db_path)
    products = db.list_products(db_path=db_path)
    docs = db.list_rag_documents(db_path=db_path)

    paid_txs = [t for t in txs if t["pagado"]]
    total_sales = sum(t["monto"] for t in paid_txs)
    avg_ticket = (total_sales / len(paid_txs)) if paid_txs else 0.0
    low_stock = [p for p in products if int(p.get("stock", 0)) <= 5]

    corpus: list[dict[str, str]] = [
        {
            "id": "kpi-summary",
            "source": "SQLite:transactions",
            "category": "Resumen",
            "title": "Resumen financiero en vivo",
            "text": (
                f"Ventas confirmadas CoDi: {len(paid_txs)} cobros por un total de ${total_sales:.2f} MXN. "
                f"Ticket promedio: ${avg_ticket:.2f} MXN. Transacciones totales registradas: {len(txs)}."
            ),
        }
    ]

    for tx in txs[:25]:
        estado = "pagado" if tx["pagado"] else "pendiente"
        corpus.append(
            {
                "id": f"tx-{tx['txId']}",
                "source": "SQLite:transactions",
                "category": "Cobro CoDi",
                "title": f"{tx['concepto']} ({tx['txId']})",
                "text": f"Cobro {tx['txId']} por ${tx['monto']:.2f} MXN concepto {tx['concepto']} estado {estado}.",
            }
        )

    for prod in products:
        stock = int(prod.get("stock", 0))
        alerta = "stock bajo crítico" if stock <= 5 else "stock saludable"
        corpus.append(
            {
                "id": f"prod-{prod['id']}",
                "source": "SQLite:products",
                "category": "Inventario",
                "title": prod["nombre"],
                "text": (
                    f"Producto {prod['nombre']} categoría {prod.get('categoria', 'General')} "
                    f"precio ${prod['precio']:.2f} MXN existencias {stock} ({alerta})."
                ),
            }
        )

    for doc in docs:
        corpus.append(
            {
                "id": f"doc-{doc['id']}",
                "source": "SQLite:rag_documents",
                "category": doc.get("category") or "Conocimiento",
                "title": doc["title"],
                "text": f"{doc['title']}: {doc['content']}",
            }
        )

    metrics = {
        "paidCount": len(paid_txs),
        "totalSales": round(total_sales, 2),
        "avgTicket": round(avg_ticket, 2),
        "productCount": len(products),
        "lowStockCount": len(low_stock),
        "lowStockNames": [p["nombre"] for p in low_stock[:5]],
        "docCount": len(docs),
    }
    return corpus, metrics


def retrieve_context(
    query: str, corpus: list[dict[str, str]], top_k: int = 5
) -> list[dict[str, Any]]:
    """Retrieve the top-k most relevant chunks using BM25Okapi + numpy ranking."""
    if not corpus:
        return []

    tokenized_corpus = [_tokenize(doc["text"] + " " + doc["title"]) for doc in corpus]
    bm25 = BM25Okapi(tokenized_corpus)
    q_tokens = _tokenize(query or "ventas cobros codi inventario recomendaciones negocio")
    scores = np.array(bm25.get_scores(q_tokens), dtype=float)

    top_indices = np.argsort(scores)[::-1][:top_k]
    results = []
    for idx in top_indices:
        doc = corpus[int(idx)]
        results.append(
            {
                "id": doc["id"],
                "source": doc["source"],
                "category": doc["category"],
                "title": doc["title"],
                "text": doc["text"],
                "score": round(float(scores[int(idx)]), 4),
            }
        )
    return results


def _local_fallback_recommendations(
    query: str, metrics: dict[str, Any], retrieved: list[dict[str, Any]]
) -> tuple[str, list[dict[str, str]]]:
    """Generate deterministic grounded recommendations when no BYOK LLM key is provided."""
    recs: list[dict[str, str]] = []
    if metrics["paidCount"] > 0:
        recs.append(
            {
                "category": "Ventas CoDi",
                "title": f"{metrics['paidCount']} cobros confirmados (${metrics['totalSales']:.2f} MXN)",
                "detail": (
                    f"Tu ticket promedio actual es de ${metrics['avgTicket']:.2f} MXN. "
                    "Impulsa combos en mostrador para elevarlo entre 15% y 25% sin comisiones CoDi."
                ),
            }
        )
    else:
        recs.append(
            {
                "category": "Primer Cobro",
                "title": "Activa tu flujo de cobro CoDi",
                "detail": "Registra tu primer cobro CoDi en la pestaña Cobrar para alimentar las métricas en tiempo real de SQLite.",
            }
        )

    if metrics["lowStockCount"] > 0:
        names = ", ".join(metrics["lowStockNames"])
        recs.append(
            {
                "category": "Inventario Crítico",
                "title": f"{metrics['lowStockCount']} producto(s) con stock bajo",
                "detail": f"Reabastece pronto: {names}. Mantener stock disponible evita ventas perdidas en hora pico.",
            }
        )

    if retrieved:
        top = retrieved[0]
        recs.append(
            {
                "category": f"RAG • {top['category']}",
                "title": top["title"],
                "detail": top["text"],
            }
        )

    answer = (
        f"Análisis RAG local (BM25) sobre {metrics['paidCount']} cobros confirmados, "
        f"{metrics['productCount']} productos y {metrics['docCount']} documentos de conocimiento."
    )
    if query.strip():
        answer += f" Consulta: «{query.strip()}»."
    return answer, recs


def _parse_llm_json(raw_text: str) -> dict[str, Any] | None:
    cleaned = raw_text.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        data = json.loads(cleaned)
        if isinstance(data, dict):
            return data
    except json.JSONDecodeError:
        pass
    return None


def run_rag_insights(
    query: str = "",
    base_url: str | None = None,
    api_key: str | None = None,
    model: str | None = None,
    db_path: str | None = None,
) -> dict[str, Any]:
    """Run full RAG pipeline: BM25 retrieval from SQLite + optional BYOK LLM generation."""
    corpus, metrics = build_corpus(db_path=db_path)
    effective_query = query.strip() or "resumen de ventas inventario stock bajo recomendaciones CoDi"
    retrieved = retrieve_context(effective_query, corpus, top_k=5)

    clean_key = (api_key or "").strip()
    chosen_model = (model or "").strip() or DEFAULT_MODEL
    chosen_base = normalize_base_url(base_url)

    if not clean_key:
        answer, recs = _local_fallback_recommendations(query, metrics, retrieved)
        return {
            "mode": "rag_local_bm25",
            "model": "BM25Okapi (local)",
            "baseUrl": chosen_base,
            "answer": answer,
            "recommendations": recs,
            "retrievedSources": retrieved,
            "metrics": metrics,
        }

    context_block = "\n".join(
        f"- [{item['source']} | {item['category']}] {item['text']}"
        for item in retrieved
    )
    system_prompt = (
        "Eres el asistente de inteligencia de negocios de CobroSmart (POS CoDi en México). "
        "Responde SIEMPRE en español basándote estrictamente en el contexto recuperado por RAG. "
        "Devuelve exclusivamente JSON válido con la estructura: "
        '{"answer": "respuesta breve y accionable", '
        '"recommendations": [{"category": "Categoría", "title": "Título corto", "detail": "Acción concreta"}]} '
        "(máximo 3 recomendaciones)."
    )
    user_prompt = (
        f"Consulta del comercio: {effective_query}\n\n"
        f"Métricas SQLite actuales: {json.dumps(metrics, ensure_ascii=False)}\n\n"
        f"Contexto recuperado (BM25):\n{context_block}"
    )

    try:
        client = create_byok_client(chosen_base, clean_key)
        completion = None
        last_exc = None
        for attempt in range(3):
            try:
                completion = client.chat.completions.create(
                    model=chosen_model,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    temperature=0.3,
                )
                break
            except Exception as e:
                last_exc = e
                if "503" in str(e) or "429" in str(e):
                    time.sleep(2.0 * (attempt + 1))
                    continue
                raise
        if completion is None:
            raise last_exc
        raw_content = completion.choices[0].message.content or ""
        parsed = _parse_llm_json(raw_content)
        if parsed and isinstance(parsed.get("recommendations"), list):
            recs = [
                {
                    "category": str(r.get("category", "IA RAG")),
                    "title": str(r.get("title", "Recomendación")),
                    "detail": str(r.get("detail", "")),
                }
                for r in parsed["recommendations"][:4]
                if isinstance(r, dict)
            ]
            answer = str(parsed.get("answer") or raw_content).strip()
        else:
            answer = raw_content.strip()
            recs = [
                {
                    "category": f"BYOK • {chosen_model}",
                    "title": "Análisis RAG generado",
                    "detail": answer,
                }
            ]

        return {
            "mode": "rag_byok_llm",
            "model": chosen_model,
            "baseUrl": chosen_base,
            "answer": answer,
            "recommendations": recs,
            "retrievedSources": retrieved,
            "metrics": metrics,
        }
    except Exception as exc:
        answer, recs = _local_fallback_recommendations(query, metrics, retrieved)
        return {
            "mode": "rag_local_fallback",
            "model": chosen_model,
            "baseUrl": chosen_base,
            "providerError": str(exc),
            "answer": answer,
            "recommendations": recs,
            "retrievedSources": retrieved,
            "metrics": metrics,
        }
