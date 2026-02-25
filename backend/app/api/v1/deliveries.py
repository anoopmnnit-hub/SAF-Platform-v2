from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import models
from app.db.session import get_db
from app.schemas import DeliveryCreate, DeliveryRead


router = APIRouter()


@router.get("/deliveries", response_model=List[DeliveryRead])
def list_deliveries(db: Session = Depends(get_db)) -> List[DeliveryRead]:
    """List all deliveries (basic MVP, later add filters and pagination)."""
    return db.query(models.Delivery).all()


@router.post("/deliveries", response_model=DeliveryRead, status_code=201)
def create_delivery(payload: DeliveryCreate, db: Session = Depends(get_db)) -> DeliveryRead:
    """Create a single delivery record.

    In the full intake flow this would be used by the file-import pipeline
    after validations and unit conversions.
    """
    delivery = models.Delivery(**payload.model_dump())
    db.add(delivery)
    db.commit()
    db.refresh(delivery)
    return delivery


@router.put("/deliveries/{delivery_id}", response_model=DeliveryRead)
def update_delivery(
    delivery_id: str,
    payload: DeliveryCreate,
    db: Session = Depends(get_db),
) -> DeliveryRead:
    """Update mutable delivery fields. DeliveryID itself is immutable."""
    delivery: models.Delivery | None = (
        db.query(models.Delivery).filter(models.Delivery.DeliveryID == delivery_id).first()
    )
    if not delivery:
        raise HTTPException(status_code=404, detail="Delivery not found")

    data = payload.model_dump()
    # Do not allow primary key change
    data.pop("DeliveryID", None)

    for key, value in data.items():
        setattr(delivery, key, value)

    db.commit()
    db.refresh(delivery)
    return delivery


@router.delete("/deliveries/{delivery_id}", status_code=204)
def delete_delivery(
    delivery_id: str,
    db: Session = Depends(get_db),
) -> None:
    """Permanently delete a delivery record."""
    delivery: models.Delivery | None = (
        db.query(models.Delivery).filter(models.Delivery.DeliveryID == delivery_id).first()
    )
    if not delivery:
        raise HTTPException(status_code=404, detail="Delivery not found")
    db.delete(delivery)
    db.commit()
