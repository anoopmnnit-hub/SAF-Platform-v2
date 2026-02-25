from typing import List
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session
import pandas as pd
import io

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


@router.delete("/contracts/{contract_id}", status_code=204)
def delete_contract(
    contract_id: str,
    db: Session = Depends(get_db),
) -> None:
    """Permanently delete a contract record."""
    contract: models.Contract | None = (
        db.query(models.Contract).filter(models.Contract.ContractID == contract_id).first()
    )
    if not contract:
        raise HTTPException(status_code=404, detail="Contract not found")
    db.delete(contract)
    db.commit()


@router.post("/contracts/upload", status_code=201)
async def upload_contracts(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """
    Parse a CSV or Excel file and create contracts in the database.
    Expected columns: ContractID, Supplier, TotalVolume, VolumeUnit, Feedstock, ProductionPathway, REDCategory, StartDate, EndDate
    """
    if not file.filename.endswith(('.csv', '.xls', '.xlsx')):
        raise HTTPException(status_code=400, detail="Only CSV or Excel files are accepted.")

    contents = await file.read()
    try:
        if file.filename.endswith('.csv'):
            df = pd.read_csv(io.BytesIO(contents))
        else:
            df = pd.read_excel(io.BytesIO(contents))
        
        # Replace NaNs with None/empty strings where appropriate
        df = df.where(pd.notna(df), None)

        created_count = 0
        for _, row in df.iterrows():
            if not row.get("ContractID") or not row.get("Supplier"):
                continue  # Skip rows missing critical data

            # Convert datetimes to date strings if needed
            start_date = row.get("StartDate")
            if isinstance(start_date, pd.Timestamp):
                start_date = start_date.strftime("%Y-%m-%d")
            
            end_date = row.get("EndDate")
            if isinstance(end_date, pd.Timestamp):
                end_date = end_date.strftime("%Y-%m-%d")

            # Check if exists
            existing = db.query(models.Contract).filter(models.Contract.ContractID == str(row["ContractID"]).strip()).first()
            if existing:
                continue
            
            # Create payload manually
            c = models.Contract(
                ContractID=str(row["ContractID"]).strip(),
                Supplier=str(row["Supplier"]).strip(),
                TotalVolume=float(row.get("TotalVolume", 0)),
                VolumeUnit=str(row.get("VolumeUnit", "MT")).strip(),
                Feedstock=str(row.get("Feedstock", "")).strip(),
                ProductionPathway=str(row.get("ProductionPathway", "")).strip(),
                REDCategory=str(row.get("REDCategory", "")).strip(),
                StartDate=start_date,
                EndDate=end_date,
            )
            db.add(c)
            created_count += 1
            
        db.commit()
        return {"message": f"Successfully imported {created_count} contracts."}

    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error processing file: {str(e)}")
