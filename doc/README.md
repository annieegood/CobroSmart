# CobroSmart — Presentación y Entregables (Hackatón México 2026)

## 1. Descripción del Proyecto
**CobroSmart** es un punto de venta (POS) inteligente con cobros **CoDi**, persistencia en **SQLite**, motor **RAG** (`rank_bm25` + `numpy`) y soporte **BYOK (Bring Your Own Key)** compatible con cualquier proveedor OpenAI-compatible (Google AI Studio / Gemini, OpenAI, OpenRouter, Groq, Ollama).

## 2. Flujo de Demostración (8 Pasos)
1. Abrir el producto en `http://localhost:8000` ([captura_1_pos_inicio.png](./captura_1_pos_inicio.png)).
2. En **Cobrar**, ingresar `$150.50` como monto y `"Café y pan"` como concepto.
3. Presionar **Generar QR CoDi** ([captura_3_qr_codi.png](./captura_3_qr_codi.png)).
4. Presionar **Simular pago confirmado** → aparece **"¡Pago recibido!"** y se suma en **Últimos cobros hoy** ([captura_4_pago_confirmado.png](./captura_4_pago_confirmado.png)).
5. Presionar **Nuevo cobro**.
6. En **Stock**, agregar `Refresco`, precio `$20`, stock `5`, y presionar **Agregar al catálogo** → se marca como **stock bajo (`1 bajos`)** ([captura_5_stock_bajo.png](./captura_5_stock_bajo.png)).
7. Presionar **+ Cobrar** en `Refresco` → regresa a **Cobrar** con monto (`20.00`) y concepto (`Refresco`) ya llenos ([captura_6_cobrar_producto.png](./captura_6_cobrar_producto.png)).
8. En **Panel IA**, revisar las ventas de hoy (`$150.50 MXN`), el promedio por cobro (`$150.50 MXN`), configurar **BYOK** con Google AI Studio (`70 modelos` cargados dinámicamente, [captura_2_byok_gemini.png](./captura_2_byok_gemini.png)) y consultar el **Asistente IA con RAG** ([captura_7_panel_ia_rag.png](./captura_7_panel_ia_rag.png)).

## 3. Video de Demostración
- **[demo_cobrosmart.mp4](./demo_cobrosmart.mp4)** — Video promocional y demo en `1920x1080` a `60fps` con motion graphics estilo Apple y pista musical original libre de licencias a `120 BPM`.

## 4. Cómo ejecutar localmente
```bash
pip install -r backend/requirements.txt
cd backend
cp .env.example .env
python3 server.py
```
Abrir `http://localhost:8000` en el navegador.

## 5. Pruebas automatizadas
```bash
cd backend
python3 test_backend.py
```
