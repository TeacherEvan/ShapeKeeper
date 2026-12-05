"""SQLite ledger for Zapper checkout orders.

Plain licence keys are never written to disk; only their SHA-256 hashes are.
Webhook handling is idempotent: a replayed notification cannot issue a second
key or overwrite a terminal status.
"""

import hashlib
import hmac
import sqlite3
import threading
from datetime import datetime, timezone


def _utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def hash_claim(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class OrderStore:
    def __init__(self, db_path: str):
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS orders (
                order_id TEXT PRIMARY KEY,
                product_id TEXT NOT NULL,
                amount_cents INTEGER NOT NULL,
                session_id TEXT,
                claim_hash TEXT NOT NULL,
                status TEXT NOT NULL,
                payment_reference TEXT,
                licence_hash TEXT,
                created_at TEXT NOT NULL,
                paid_at TEXT
            )
            """
        )
        self._conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_orders_session_id ON orders(session_id)"
        )
        self._conn.commit()

    def create(self, order_id, product_id, amount_cents, claim_hash, session_id=""):
        with self._lock:
            self._conn.execute(
                "INSERT INTO orders (order_id, product_id, amount_cents, session_id, claim_hash, status, created_at) "
                "VALUES (?, ?, ?, ?, ?, 'pending', ?)",
                (order_id, product_id, int(amount_cents), session_id, claim_hash, _utc_now()),
            )
            self._conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_orders_session_id ON orders(session_id)"
        )
        self._conn.commit()

    def get(self, order_id):
        with self._lock:
            row = self._conn.execute("SELECT * FROM orders WHERE order_id = ?", (order_id,)).fetchone()
            return dict(row) if row else None

    def get_by_session_id(self, session_id):
        if not session_id:
            return None
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM orders WHERE session_id = ? LIMIT 1", (str(session_id),)
            ).fetchone()
            return dict(row) if row else None

    def count(self):
        with self._lock:
            return self._conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0]

    def all_orders(self):
        with self._lock:
            return [dict(row) for row in self._conn.execute("SELECT * FROM orders")]

    def set_session_id(self, order_id, session_id):
        with self._lock:
            with self._conn:
                self._conn.execute(
                    "UPDATE orders SET session_id = ? WHERE order_id = ?",
                    (session_id, order_id),
                )

    def claim_matches(self, order, claim_token):
        expected = order.get("claim_hash", "") if order else ""
        return bool(expected) and hmac.compare_digest(expected, hash_claim(claim_token))

    def mark_paid(self, order_id, payment_reference, licence_hash):
        """Return True only when this call performed the pending -> paid transition."""
        with self._lock:
            with self._conn:
                cursor = self._conn.execute(
                    "UPDATE orders SET status = 'paid', payment_reference = ?, licence_hash = ?, paid_at = ? "
                    "WHERE order_id = ? AND status = 'pending'",
                    (payment_reference, licence_hash, _utc_now(), order_id),
                )
                return cursor.rowcount == 1

    def mark_failed(self, order_id, payment_reference):
        with self._lock:
            with self._conn:
                self._conn.execute(
                    "UPDATE orders SET status = 'failed', payment_reference = ? "
                    "WHERE order_id = ? AND status = 'pending'",
                    (payment_reference, order_id),
                )

    def close(self):
        with self._lock:
            self._conn.close()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self.close()
