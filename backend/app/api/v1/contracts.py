from typing import List
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import models
from app.db.session import get_db
from app.schemas import ContractCreate, ContractRead


router = APIRouter()


@router.get("/contracts", response_model=List[ContractRead])
def list_contracts(db: Session = Depends(get_db)) -> List[ContractRead]:
    """List contracts with simple remaining volume and expiry status."""
    today = date.today()
    contracts = db.query(models.Contract).all()
    result: List[ContractRead] = []

    for c in contracts:
        # In a real implementation, delivered_volume would be aggregated from deliveries.
        delivered_volume = 0
        remaining = c.TotalVolume - delivered_volume
        is_expired = c.EndDate < today

        result.append(
            ContractRead(
                ContractID=c.ContractID,
                Supplier=c.Supplier,
                TotalVolume=c.TotalVolume,
                VolumeUnit=c.VolumeUnit,
                Feedstock=c.Feedstock,
                ProductionPathway=c.ProductionPathway,
                REDCategory=c.REDCategory,
                StartDate=c.StartDate,
                EndDate=c.EndDate,
                remaining_volume=remaining,
                is_expired=is_expired,
            )
        )

    return result


@router.post("/contracts", response_model=ContractRead, status_code=201)
def create_contract(payload: ContractCreate, db: Session = Depends(get_db)) -> ContractRead:
    contract = models.Contract(**payload.model_dump())
    db.add(contract)
    db.commit()
    db.refresh(contract)

    return ContractRead(
        **payload.model_dump(),
        remaining_volume=contract.TotalVolume,
        is_expired=False,
    )


@router.put("/contracts/{contract_id}", response_model=ContractRead)
def update_contract(
    contract_id: str,
    payload: ContractCreate,
    db: Session = Depends(get_db),
) -> ContractRead:
    """Update mutable contract fields. ContractID itself is immutable."""
    contract: models.Contract | None = (
        db.query(models.Contract).filter(models.Contract.ContractID == contract_id).first()
    )
    if not contract:
        raise HTTPException(status_code=404, detail="Contract not found")

    data = payload.model_dump()
    data.pop("ContractID", None)

    for key, value in data.items():
        setattr(contract, key, value)

    db.commit()
    db.refresh(contract)

    # Recompute remaining volume and expiry flag
    today = date.today()
    delivered_volume = 0
    remaining = contract.TotalVolume - delivered_volume
    is_expired = contract.EndDate < today

    return ContractRead(
        ContractID=contract.ContractID,
        Supplier=contract.Supplier,
        TotalVolume=contract.TotalVolume,
        VolumeUnit=contract.VolumeUnit,
        Feedstock=contract.Feedstock,
        ProductionPathway=contract.ProductionPathway,
        REDCategory=contract.REDCategory,
        StartDate=contract.StartDate,
        EndDate=contract.EndDate,
        remaining_volume=remaining,
        is_expired=is_expired,
    )

