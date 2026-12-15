"""SQLite database layer for CobroSmart backend."""

import os
import sqlite3
from datetime import datetime, timezone

DB_PATH = os.environ.get(
    "COBROS_DB_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "cobrosmart.db"),
)


def get_connection(db_path: str | None = None) -> sqlite3.Connection:
    """Return a SQLite connection with row_factory set to sqlite3.Row."""
    conn = sqlite3.connect(db_path or DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: str | None = None) -> None:
    """Initialize SQLite tables if they do not exist."""
    with get_connection(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tx_id TEXT UNIQUE NOT NULL,
                referencia TEXT NOT NULL,
                monto REAL NOT NULL,
                concepto TEXT NOT NULL,
                qr_url TEXT NOT NULL,
                pagado INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                paid_at TEXT
            );

            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nombre TEXT NOT NULL,
                precio REAL NOT NULL,
                categoria TEXT DEFAULT 'General',
                stock INTEGER DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS rag_documents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                category TEXT DEFAULT 'Negocio',
                created_at TEXT NOT NULL
            );
            """
        )
        conn.commit()
    seed_rag_documents(db_path)


def create_transaction(
    tx_id: str,
    referencia: str,
    monto: float,
    concepto: str,
    qr_url: str,
    db_path: str | None = None,
) -> dict:
    """Insert a new pending CoDi transaction."""
    now = datetime.now(timezone.utc).isoformat()
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO transactions (tx_id, referencia, monto, concepto, qr_url, pagado, created_at)
            VALUES (?, ?, ?, ?, ?, 0, ?)
            """,
            (tx_id, referencia, monto, concepto, qr_url, now),
        )
        conn.commit()
    return {
        "txId": tx_id,
        "referencia": referencia,
        "monto": monto,
        "concepto": concepto,
        "qrUrl": qr_url,
        "pagado": False,
        "createdAt": now,
    }


def get_transaction(tx_id: str, db_path: str | None = None) -> dict | None:
    """Fetch a transaction by tx_id."""
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM transactions WHERE tx_id = ?", (tx_id,)
        ).fetchone()
    if row is None:
        return None
    return {
        "txId": row["tx_id"],
        "referencia": row["referencia"],
        "monto": row["monto"],
        "concepto": row["concepto"],
        "qrUrl": row["qr_url"],
        "pagado": bool(row["pagado"]),
        "createdAt": row["created_at"],
        "paidAt": row["paid_at"],
    }


def mark_transaction_paid(tx_id: str, db_path: str | None = None) -> bool:
    """Mark a transaction as paid. Returns True if a row was updated."""
    now = datetime.now(timezone.utc).isoformat()
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "UPDATE transactions SET pagado = 1, paid_at = ? WHERE tx_id = ?",
            (now, tx_id),
        )
        conn.commit()
        return cur.rowcount > 0


def list_transactions(limit: int = 50, db_path: str | None = None) -> list[dict]:
    """List recent transactions."""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM transactions ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return [
        {
            "txId": r["tx_id"],
            "referencia": r["referencia"],
            "monto": r["monto"],
            "concepto": r["concepto"],
            "pagado": bool(r["pagado"]),
            "createdAt": r["created_at"],
            "paidAt": r["paid_at"],
        }
        for r in rows
    ]


def list_products(db_path: str | None = None) -> list[dict]:
    """List all products."""
    with get_connection(db_path) as conn:
        rows = conn.execute("SELECT * FROM products ORDER BY id DESC").fetchall()
    return [dict(r) for r in rows]


def create_product(
    nombre: str,
    precio: float,
    categoria: str = "General",
    stock: int = 0,
    db_path: str | None = None,
) -> dict:
    """Insert a new product."""
    now = datetime.now(timezone.utc).isoformat()
    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO products (nombre, precio, categoria, stock, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (nombre, precio, categoria, stock, now),
        )
        conn.commit()
        product_id = cur.lastrowid
    return {
        "id": product_id,
        "nombre": nombre,
        "precio": precio,
        "categoria": categoria,
        "stock": stock,
        "createdAt": now,
    }


def seed_rag_documents(db_path: str | None = None) -> None:
    """Seed initial RAG knowledge base documents if table is empty."""
    with get_connection(db_path) as conn:
        count = conn.execute("SELECT COUNT(*) FROM rag_documents").fetchone()[0]
        if count > 0:
            return
        now = datetime.now(timezone.utc).isoformat()
        defaults = [
            (
                "Reglas CoDi en México",
                "CoDi (Cobro Digital) permite recibir pagos inmediatos 24/7 sin comisiones bancarias para comercios. Ideal para tickets pequeños y medianos en mostrador.",
                "CoDi",
            ),
            (
                "Control de Inventario Crítico",
                "Cuando un producto tiene 5 o menos unidades en stock se considera inventario bajo y conviene reabastecer o promover combos con productos de alto margen.",
                "Inventario",
            ),
            (
                "Estrategia de Ticket Promedio",
                "Ofrecer productos complementarios en caja (ej. bebida + pan o botana) incrementa el ticket promedio entre 15% y 25% sin costo adicional de adquisición.",
                "Ventas",
            ),
        ]
        conn.executemany(
            "INSERT INTO rag_documents (title, content, category, created_at) VALUES (?, ?, ?, ?)",
            [(t, c, cat, now) for t, c, cat in defaults],
        )
        conn.commit()


def list_rag_documents(db_path: str | None = None) -> list[dict]:
    """List all knowledge documents stored for RAG."""
    with get_connection(db_path) as conn:
        rows = conn.execute("SELECT * FROM rag_documents ORDER BY id DESC").fetchall()
    return [dict(r) for r in rows]


def add_rag_document(
    title: str,
    content: str,
    category: str = "Negocio",
    db_path: str | None = None,
) -> dict:
    """Insert a custom business knowledge document into SQLite for RAG."""
    now = datetime.now(timezone.utc).isoformat()
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "INSERT INTO rag_documents (title, content, category, created_at) VALUES (?, ?, ?, ?)",
            (title, content, category, now),
        )
        conn.commit()
        doc_id = cur.lastrowid
    return {
        "id": doc_id,
        "title": title,
        "content": content,
        "category": category,
        "createdAt": now,
    }
