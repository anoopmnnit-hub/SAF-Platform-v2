# SAF Compliance Platform

A comprehensive platform for managing SAF (Sustainable Aviation Fuel) Deliveries, Purchase Contracts, and Certificates (PoS/PoC) to support FuelEU Aviation compliance.

## 🚀 Quick Start (Windows)

The easiest way to get everything running is to use the provided startup script.

1.  **Open PowerShell** in the project root directory.
2.  **Run the startup script:**
    ```powershell
    .\start.ps1
    ```

This script will automatically:
- Create a Python virtual environment (`venv`) for the backend.
- Install all backend dependencies.
- Initialize the database tables.
- Install all frontend dependencies (`node_modules`).
- Launch both the Backend (FastAPI) and Frontend (React/Vite).

---

## 🛠️ Manual Setup

If you prefer to set things up manually, follow these steps:

### 1. Prerequisites
- **Python 3.10+**
- **Node.js 18+**
- **PostgreSQL** (Running locally or accessible via network)

### 2. Backend Setup
1. Navigate to the backend folder:
   ```bash
   cd backend
   ```
2. Create and activate a virtual environment:
   ```bash
   python -m venv venv
   .\venv\Scripts\Activate.ps1
   ```
3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
4. Configure your database:
   *(Update `backend/app/db/session.py` or set a `DATABASE_URL` environment variable if needed)*
5. Initialize tables:
   ```bash
   python create_tables.py
   ```
6. Run the server:
   ```bash
   uvicorn app.main:app --reload
   ```

### 3. Frontend Setup
1. Navigate to the frontend folder:
   ```bash
   cd frontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the development server:
   ```bash
   npm run dev
   ```

---

## 📖 Project Structure
- **/backend**: FastAPI application, database models, and API routes.
- **/frontend**: React application with Vite, TailwindCSS, and TypeScript.
- **start.ps1**: Automation script for local development.

## 🧪 Testing
To run backend tests:
```bash
cd backend
pytest
```

## 📬 API Documentation
Once the backend is running, you can access the interactive API docs at:
[http://localhost:8000/docs](http://localhost:8000/docs)
