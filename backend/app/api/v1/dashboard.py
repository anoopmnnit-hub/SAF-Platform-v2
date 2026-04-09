from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.api.v1.auth import get_current_user
from app.db.models.user import User
from app.db.session import get_db
from app.db import models
from app.repositories.certificate_repository import CertificateRepository

router = APIRouter()

@router.get("/stats")
def get_dashboard_stats(
    year: Optional[int] = Query(None, description="Filter dashboard stats by year"),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Get high-level dashboard metrics filtered by year."""
    cert_repo = CertificateRepository(db)

    target_year = year if year else datetime.now().year

    # Certified volume from PoS certificates
    certified_volume = cert_repo.get_total_volume_for_year(target_year)

    # Planned volume: SUM from supplier_volumes table for the selected year
    planned_result = (
        db.query(func.sum(models.SupplierVolume.planned_volume_tons))
        .filter(models.SupplierVolume.year == target_year)
        .scalar()
    )
    total_planned = float(planned_result) if planned_result else 0.0

    mandate_pct = (certified_volume / total_planned * 100) if total_planned > 0 else 0
    avg_ghg = cert_repo.get_avg_ghg_intensity_for_year(target_year)

    airport_dist = cert_repo.get_volume_distribution_by_airport(target_year)
    country_dist = cert_repo.get_volume_distribution_by_country(target_year)
    ghg_trend = cert_repo.get_ghg_intensity_by_month(target_year)

    return {
        "certified_volume": certified_volume,
        "total_planned": total_planned,
        "mandate_fulfillment": mandate_pct,
        "avg_ghg_intensity": avg_ghg,
        "year": target_year,
        "airport_distribution": airport_dist,
        "country_distribution": country_dist,
        "ghg_intensity_trend": ghg_trend,
    }
