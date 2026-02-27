from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api.v1 import deliveries, contracts, certificates


def create_app() -> FastAPI:
    app = FastAPI(
        title="SAF Compliance Platform API",
        version="0.1.0",
        description=(
            "Monolithic backend for SAF Delivery, Contract, and Certificate intake "
            "and reconciliation to support FuelEU Aviation compliance."
        ),
    )

    # CORS for local React frontend
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://localhost:3000", "*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Routers
    app.include_router(deliveries.router, prefix="/api/v1/deliveries", tags=["deliveries"])
    app.include_router(contracts.router, prefix="/api/v1/contracts", tags=["contracts"])
    app.include_router(certificates.router, prefix="/api/v1/certificates", tags=["certificates"])

    return app


app = create_app()

