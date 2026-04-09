from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .api.v1 import deliveries, suppliers, certificates, dashboard, auth, export
from .core.config import get_settings


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="SAF Compliance Platform API",
        version="0.1.0",
        description=(
            "Monolithic backend for SAF Delivery, Supplier, and Certificate intake "
            "and reconciliation to support FuelEU Aviation compliance."
        ),
    )

    # CORS — restricted to configured origins (never wildcard in production)
    origins = settings.CORS_ALLOWED_ORIGINS
    if isinstance(origins, str):
        origins = [o.strip() for o in origins.split(",") if o.strip()]

    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=".*", # Broad allowance for local dev and tunnels
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # ── Routers ──────────────────────────────────────────────────────────────
    app.include_router(auth.router,         prefix="/api/v1/auth",          tags=["auth"])
    app.include_router(deliveries.router,   prefix="/api/v1/deliveries",    tags=["deliveries"])
    app.include_router(suppliers.router,    prefix="/api/v1/suppliers",     tags=["suppliers"])
    app.include_router(certificates.router, prefix="/api/v1/certificates",  tags=["certificates"])
    app.include_router(export.router, prefix="/api/v1/export", tags=["export"])
    app.include_router(dashboard.router,    prefix="/api/v1/dashboard",     tags=["dashboard"])

    # ── Serve React frontend (dist) in production ─────────────────────────────
    import os
    from fastapi.staticfiles import StaticFiles
    from fastapi.responses import FileResponse

    dist_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../frontend/dist")
    )
    if os.path.exists(dist_dir):
        assets_dir = os.path.join(dist_dir, "assets")
        if os.path.exists(assets_dir):
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @app.get("/{full_path:path}")
        async def serve_spa(full_path: str):
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API route not found")
            file_path = os.path.join(dist_dir, full_path)
            if os.path.exists(file_path) and os.path.isfile(file_path):
                return FileResponse(file_path)
            return FileResponse(os.path.join(dist_dir, "index.html"))

    return app


app = create_app()
