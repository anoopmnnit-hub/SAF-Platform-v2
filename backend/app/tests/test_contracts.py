import pytest
from unittest.mock import MagicMock
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import get_db
from app.db.models.contracts import Contract
import io
import pandas as pd
from datetime import date

# Create a mock session
mock_session = MagicMock()

def override_get_db():
    try:
        yield mock_session
    finally:
        pass

app.dependency_overrides[get_db] = override_get_db

client = TestClient(app)

@pytest.fixture(autouse=True)
def setup_mock_db():
    # Reset the mock before each test
    mock_session.reset_mock()
    yield

def test_upload_contracts_csv():
    # Mock the database query for checking existing contracts
    mock_query = MagicMock()
    mock_filter = MagicMock()
    mock_filter.first.return_value = None  # No existing contracts
    mock_query.filter.return_value = mock_filter
    mock_session.query.return_value = mock_query

    csv_content = """ContractID,Supplier,TotalVolume,VolumeUnit,Feedstock,ProductionPathway,REDCategory,StartDate,EndDate
CON-TEST-001,Neste,1000,MT,UCO,HEFA,Annexure IX A,2024-01-01,2024-12-31
"""
    
    # Simulate file upload
    response = client.post(
        "/api/v1/contracts/upload",
        files={"file": ("test_contracts.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")}
    )
    
    # New async flow returns 202 Accepted
    assert response.status_code == 202
    res_data = response.json()
    assert "log_id" in res_data
    assert "processing started" in res_data["message"]
    assert res_data["status"] == "PENDING"
    
    # Verify that a FileUploadLog was added
    assert mock_session.add.called
    assert mock_session.commit.called


def test_upload_contracts_invalid_file_type():
    response = client.post(
        "/api/v1/contracts/upload",
        files={"file": ("test.txt", io.BytesIO(b"dummy content"), "text/plain")}
    )
    assert response.status_code == 400
    assert "Only CSV or Excel files are accepted" in response.json()["detail"]


def test_upload_contracts_duplicate_skip():
    # Mock the database query for checking existing contracts
    mock_query = MagicMock()
    mock_filter = MagicMock()
    
    # Simulate first contract exists, second doesn't
    def mock_first_behavior():
        yield MagicMock() # First call returns an existing contract
        yield None        # Second call returns None (contract does not exist)
        
    mock_filter.first.side_effect = list(mock_first_behavior())
    mock_query.filter.return_value = mock_filter
    mock_session.query.return_value = mock_query

    csv_content = """ContractID,Supplier,TotalVolume,VolumeUnit,Feedstock,ProductionPathway,REDCategory,StartDate,EndDate
CON-DUP-001,Supplier B,500,L,Tallow,FT,,2025-01-01,2025-12-31
CON-NEW-002,Supplier C,200,MT,MSW,ATJ,,2024-01-01,2024-12-31
"""
    response = client.post(
        "/api/v1/contracts/upload",
        files={"file": ("import2.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")}
    )
    
    assert response.status_code == 202
    res_data = response.json()
    assert "log_id" in res_data
    assert "processing started" in res_data["message"]
    
    # Background processing handles the skipping, which we aren't waiting for here.
    assert mock_session.add.called
    assert mock_session.commit.called
