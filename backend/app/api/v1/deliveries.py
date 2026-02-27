from typing import List, Optional
from datetime import date, datetime
import os
import shutil
import logging
import pandas as pd

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, BackgroundTasks
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.db import models
from app.db.session import get_db, SessionLocal
from app.schemas import DeliveryCreate, DeliveryRead, UploadLogRead, UploadLogDetails
from app.schemas.pagination import PaginatedResponse


router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/", response_model=PaginatedResponse[DeliveryRead])
def list_deliveries(
    page: int = 1,
    size: int = 10,
    supplier: Optional[str] = None,
    unit: Optional[str] = None,
    location: Optional[str] = None,
    date_start: Optional[date] = None,
    date_end: Optional[date] = None,
    db: Session = Depends(get_db)
) -> PaginatedResponse[DeliveryRead]:
    """List all deliveries with pagination and filtering."""
    query = db.query(models.Delivery)

    if supplier:
        query = query.filter(models.Delivery.Supplier.ilike(f"%{supplier}%"))
    if unit:
        query = query.filter(models.Delivery.Unit == unit)
    if location:
        query = query.filter(models.Delivery.Location.ilike(f"%{location}%"))
    if date_start:
        query = query.filter(models.Delivery.DeliveryDate >= date_start)
    if date_end:
        query = query.filter(models.Delivery.DeliveryDate <= date_end)

    total = query.count()
    deliveries = query.offset((page - 1) * size).limit(size).all()
    return PaginatedResponse(items=deliveries, total=total, page=page, size=size)


@router.post("/", response_model=DeliveryRead, status_code=201)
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


# --- Background Processing Logic ---

def process_delivery_upload_task(log_id: int, file_path: str):
    """Background task to process the uploaded delivery file."""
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
            delivery_id = str(row.get("DeliveryID", "")).strip()
            supplier = str(row.get("Supplier", "")).strip()
            batch_no = str(row.get("BatchNo", "")).strip()
            
            if not delivery_id or not supplier or not batch_no:
                errors.append({"row": index + 2, "id": delivery_id, "error": "Missing required fields (DeliveryID, Supplier, or BatchNo)"})
                continue

            try:
                # Type conversion and date handling
                delivery_date = row.get("DeliveryDate")
                if isinstance(delivery_date, pd.Timestamp):
                    delivery_date = delivery_date.strftime("%Y-%m-%d")
                elif pd.isna(delivery_date) or not delivery_date:
                    errors.append({"row": index + 2, "id": delivery_id, "error": "Missing DeliveryDate"})
                    continue

                # Check if exists
                existing = db.query(models.Delivery).filter(models.Delivery.DeliveryID == delivery_id).first()
                if existing:
                    skipped.append({"row": index + 2, "id": delivery_id, "reason": "Duplicate DeliveryID"})
                    continue
                
                # Create record
                d = models.Delivery(
                    DeliveryID=delivery_id,
                    DeliveryDate=delivery_date,
                    Supplier=supplier,
                    BatchNo=batch_no,
                    Volume=float(row.get("Volume", 0)),
                    Unit=str(row.get("Unit", "MT")).strip(),
                    Location=str(row.get("Location", "")) if row.get("Location") else None,
                    FeedstockReported=str(row.get("FeedstockReported", "")) if row.get("FeedstockReported") else None,
                    PathwayReported=str(row.get("PathwayReported", "")) if row.get("PathwayReported") else None,
                    FileLink=str(row.get("FileLink", "")) if row.get("FileLink") else None,
                )
                db.add(d)
                successful.append({"row": index + 2, "id": delivery_id})
                
            except Exception as e:
                errors.append({"row": index + 2, "id": delivery_id, "error": str(e)})
            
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
async def upload_deliveries_async(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """
    Async file upload for Deliveries. Saves the file to disk and starts a background processing task.
    Directory: backend/uploads/deliveries/YYYY-MM-DD/HH-MM-SS_<filename>
    """
    if not file.filename.endswith(('.csv', '.xls', '.xlsx')):
        raise HTTPException(status_code=400, detail="Only CSV or Excel files are accepted.")

    # Create directory structure
    today_str = date.today().strftime("%Y-%m-%d")
    now_str = datetime.now().strftime("%H-%M-%S")
    upload_dir = os.path.join("uploads", "deliveries", today_str)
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
    background_tasks.add_task(process_delivery_upload_task, log_entry.id, os.path.abspath(file_save_path))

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
    """List recent file upload logs for deliveries only."""
    query = db.query(models.FileUploadLog).filter(models.FileUploadLog.file_path.contains('deliveries'))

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
def download_delivery_upload_file(log_id: int, db: Session = Depends(get_db)):
    """Download the original uploaded file."""
    log = db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path=log.file_path, filename=log.filename, media_type='application/octet-stream')


@router.get("/upload-logs/{log_id}/preview")
def preview_delivery_upload_file(log_id: int, db: Session = Depends(get_db)):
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


@router.put("/{delivery_id}", response_model=DeliveryRead)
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


@router.delete("/{delivery_id}", status_code=204)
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
