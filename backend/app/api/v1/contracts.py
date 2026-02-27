from typing import List, Optional
from datetime import date, datetime
import os
import shutil

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, BackgroundTasks
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from sqlalchemy import func
import pandas as pd
import logging
import io

from app.db import models
from app.db.session import get_db, SessionLocal
from app.schemas import ContractCreate, ContractRead, UploadLogRead, UploadLogDetails
from app.schemas.pagination import PaginatedResponse


router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/", response_model=PaginatedResponse[ContractRead])
def list_contracts(
    page: int = 1,
    size: int = 10,
    supplier: Optional[str] = None,
    volume_unit: Optional[str] = None,
    feedstock: Optional[str] = None,
    production_pathway: Optional[str] = None,
    status: Optional[str] = None,
    valid_until_start: Optional[date] = None,
    valid_until_end: Optional[date] = None,
    db: Session = Depends(get_db)
) -> PaginatedResponse[ContractRead]:
    """List contracts with simple remaining volume, expiry status, pagination and filtering."""
    today = date.today()
    query = db.query(models.Contract)

    if supplier:
        query = query.filter(models.Contract.Supplier.ilike(f"%{supplier}%"))
    if volume_unit:
        query = query.filter(models.Contract.VolumeUnit == volume_unit)
    if feedstock:
        query = query.filter(models.Contract.Feedstock.ilike(f"%{feedstock}%"))
    if production_pathway:
        query = query.filter(models.Contract.ProductionPathway.ilike(f"%{production_pathway}%"))
    if valid_until_start:
        query = query.filter(models.Contract.EndDate >= valid_until_start)
    if valid_until_end:
        query = query.filter(models.Contract.EndDate <= valid_until_end)
    if status == "Active":
        query = query.filter(models.Contract.EndDate >= today)
    elif status == "Expired":
        query = query.filter(models.Contract.EndDate < today)

    total = query.count()
    contracts = query.offset((page - 1) * size).limit(size).all()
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

    return PaginatedResponse(items=result, total=total, page=page, size=size)


@router.post("/", response_model=ContractRead, status_code=201)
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


# --- Background Processing Logic ---

def process_upload_task(log_id: int, file_path: str):
    """Background task to process the uploaded file."""
    db = SessionLocal()
    try:
        log_entry = db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
        if not log_entry:
            return
        
        log_entry.status = "PROCESSING"
        db.commit()

        if file_path.endswith('.csv'):
            df = pd.read_csv(file_path)
        else:
            df = pd.read_excel(file_path)

        df = df.where(pd.notna(df), None)

        successful = []
        skipped = []
        errors = []

        for index, row in df.iterrows():
            contract_id = str(row.get("ContractID", "")).strip()
            supplier = str(row.get("Supplier", "")).strip()
            
            if not contract_id or not supplier:
                errors.append({"row": index + 2, "id": contract_id, "error": "Missing required fields (ContractID or Supplier)"})
                continue

            try:
                # Type conversion and date handling
                start_date = row.get("StartDate")
                if isinstance(start_date, pd.Timestamp):
                    start_date = start_date.strftime("%Y-%m-%d")
                
                end_date = row.get("EndDate")
                if isinstance(end_date, pd.Timestamp):
                    end_date = end_date.strftime("%Y-%m-%d")

                # Check if exists
                existing = db.query(models.Contract).filter(models.Contract.ContractID == contract_id).first()
                if existing:
                    skipped.append({"row": index + 2, "id": contract_id, "reason": "Duplicate ContractID"})
                    continue
                
                # Create record
                c = models.Contract(
                    ContractID=contract_id,
                    Supplier=supplier,
                    TotalVolume=float(row.get("TotalVolume", 0)),
                    VolumeUnit=str(row.get("VolumeUnit", "MT")).strip(),
                    Feedstock=str(row.get("Feedstock", "")).strip(),
                    ProductionPathway=str(row.get("ProductionPathway", "")).strip(),
                    REDCategory=str(row.get("REDCategory", "")).strip(),
                    StartDate=start_date,
                    EndDate=end_date,
                )
                db.add(c)
                successful.append({"row": index + 2, "id": contract_id})
                
            except Exception as e:
                errors.append({"row": index + 2, "id": contract_id, "error": str(e)})
            
        db.commit()
        
        log_entry.status = "COMPLETED"
        log_entry.summary = f"Processed {len(df)} rows: {len(successful)} successful, {len(skipped)} skipped, {len(errors)} errors."
        log_entry.details = {
            "successful": successful,
            "skipped": skipped,
            "errors": errors
        }
        db.commit()

    except Exception as e:
        db.rollback()
        logger.error(f"Error processing background upload {log_id}: {str(e)}")
        log_entry = db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
        if log_entry:
            log_entry.status = "FAILED"
            log_entry.summary = f"Critical error: {str(e)}"
            db.commit()
    finally:
        db.close()


@router.post("/upload", status_code=202)
async def upload_contracts_async(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """
    Async file upload. Saves the file to disk and starts a background processing task.
    Directory: backend/uploads/contracts/YYYY-MM-DD/HH-MM-SS_<filename>
    """
    if not file.filename.endswith(('.csv', '.xls', '.xlsx')):
        raise HTTPException(status_code=400, detail="Only CSV or Excel files are accepted.")

    # Create directory structure
    today_str = date.today().strftime("%Y-%m-%d")
    now_str = datetime.now().strftime("%H-%M-%S")
    upload_dir = os.path.join("uploads", "contracts", today_str)
    os.makedirs(upload_dir, exist_ok=True)

    file_save_path = os.path.join(upload_dir, f"{now_str}_{file.filename}")
    
    # Save file to disk
    try:
        with open(file_save_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not save file: {str(e)}")

    # Create log entry
    log_entry = models.FileUploadLog(
        filename=file.filename,
        file_path=os.path.abspath(file_save_path),
        status="PENDING"
    )
    db.add(log_entry)
    db.commit()
    db.refresh(log_entry)

    # Trigger background task
    background_tasks.add_task(process_upload_task, log_entry.id, os.path.abspath(file_save_path))

    return {
        "log_id": log_entry.id,
        "message": "File uploaded and processing started.",
        "status": "PENDING"
    }


@router.get("/upload-logs", response_model=PaginatedResponse[UploadLogRead])
def list_upload_logs(
    page: int = 1,
    size: int = 10,
    date_start: Optional[date] = None,
    date_end: Optional[date] = None,
    status: Optional[str] = None,
    has_errors: Optional[bool] = None,
    has_skipped: Optional[bool] = None,
    has_successful: Optional[bool] = None,
    db: Session = Depends(get_db)
):
    """List recent file upload logs for contracts only."""
    query = db.query(models.FileUploadLog).filter(models.FileUploadLog.file_path.contains('contracts'))

    if date_start:
        query = query.filter(func.date(models.FileUploadLog.timestamp) >= date_start)
    if date_end:
        query = query.filter(func.date(models.FileUploadLog.timestamp) <= date_end)
    if status:
        query = query.filter(models.FileUploadLog.status == status)
        
    if has_errors is True:
        query = query.filter(models.FileUploadLog.summary.notilike('% 0 errors.'))
    elif has_errors is False:
        query = query.filter(models.FileUploadLog.summary.ilike('% 0 errors.'))

    if has_skipped is True:
        query = query.filter(models.FileUploadLog.summary.notilike('% 0 skipped,%'))
    elif has_skipped is False:
        query = query.filter(models.FileUploadLog.summary.ilike('% 0 skipped,%'))

    if has_successful is True:
        query = query.filter(models.FileUploadLog.summary.notilike('% 0 successful,%'))
    elif has_successful is False:
        query = query.filter(models.FileUploadLog.summary.ilike('% 0 successful,%'))

    total = query.count()
    logs = query.order_by(models.FileUploadLog.timestamp.desc()).offset((page - 1) * size).limit(size).all()
    return PaginatedResponse(items=logs, total=total, page=page, size=size)


@router.get("/upload-logs/{log_id}", response_model=UploadLogDetails)
def get_upload_log_details(log_id: int, db: Session = Depends(get_db)):
    """Get detailed results for a specific upload."""
    log = db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="Upload log not found")
    return log


@router.get("/upload-logs/{log_id}/download")
def download_contract_upload_file(log_id: int, db: Session = Depends(get_db)):
    """Download the original uploaded file."""
    log = db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path=log.file_path, filename=log.filename, media_type='application/octet-stream')


@router.get("/upload-logs/{log_id}/preview")
def preview_contract_upload_file(log_id: int, db: Session = Depends(get_db)):
    """Preview the first 50 rows of the uploaded file."""
    log = db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")
    
    try:
        if log.file_path.endswith('.csv'):
            df = pd.read_csv(log.file_path, nrows=50)
        else:
            df = pd.read_excel(log.file_path, nrows=50)
        
        df = df.where(pd.notna(df), None)
        df = df.replace({float('nan'): None})
        return {"columns": df.columns.tolist(), "rows": df.to_dict(orient="records")}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not preview file: {str(e)}")


@router.put("/{contract_id}", response_model=ContractRead)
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


@router.delete("/{contract_id}", status_code=204)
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


