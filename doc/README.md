# CobroSmart — Documentación y Presentación (Hackatón México)

## 1. Descripción del Proyecto
**CobroSmart** es un punto de venta (POS) inteligente con cobros **CoDi** diseñado para comercios en México.
- **Frontend**: Interfaz POS desarrollada por `@annieegood` (`index.html`, `styles.css`, `app.js`).
- **Backend**: Servidor HTTP en Python (`backend/server.py`) con persistencia en **SQLite** (`backend/db.py`) y autenticación mediante **API Key** (`X-Pey-Api-Key`).

## 2. Arquitectura y Flujo CoDi
1. El comercio configura su **API Key** en el modal de configuración o mediante `.env` (`API_KEY=...`).
2. Al ingresar un monto y concepto, el frontend envía `POST /api/pagos/crear-qr` con el header `X-Pey-Api-Key`.
3. El backend valida la API Key, genera la referencia `CODI-XXXX` y la URL del código QR, y guarda la transacción en SQLite (`pagado = 0`).
4. El frontend consulta periódicamente `GET /api/pagos/estado/<txId>` hasta que el webhook/confirmación (`POST /api/pagos/confirmar/<txId>`) actualiza `pagado = 1` en SQLite.
5. El panel de IA (`GET /api/ia/recomendaciones`) calcula métricas en tiempo real desde SQLite.

## 3. Cómo ejecutar localmente
```bash
cd backend
cp .env.example .env
# Editar .env con tu API_KEY
python3 server.py
```
Abrir `http://localhost:8000` en el navegador.

## 4. Pruebas automatizadas
```bash
cd backend
python3 test_backend.py
```

## 5. Capturas y Presentación
- [captura_1_pos_codi.svg](./captura_1_pos_codi.svg) — Vista principal del POS y configuración de API Key.
- [captura_2_qr_pendiente.svg](./captura_2_qr_pendiente.svg) — Generación de QR CoDi y registro en SQLite.
- [captura_3_pago_confirmado.svg](./captura_3_pago_confirmado.svg) — Confirmación de pago CoDi y actualización de métricas.
