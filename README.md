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

## 🛑 Stopping the Platform

To stop all running services and free ports 8000 (backend) and 5173 (frontend):

```powershell
.\stop.ps1
```

This will:
- Kill any process listening on **port 8000** (uvicorn / FastAPI backend)
- Kill any process listening on **port 5173** (Vite / React frontend)
- Clean up any orphaned `uvicorn` or `node` processes belonging to this project

---

## 🛠️ Manual Setup

If you prefer to set things up manually, follow these steps:

### 1. Prerequisites
- **Python 3.10+**
- **Node.js 18+**
- **PostgreSQL** (Running locally or accessible via network)
- **Ollama** — for local AI-powered PDF certificate extraction
  - Install from [https://ollama.com](https://ollama.com)
  - Pull the required model: `ollama pull qwen2.5:3b`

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

## 🤖 AI Certificate Extraction

The platform uses a local LLM pipeline to automatically extract data from uploaded ISCC PoS/PoC PDF certificates. No data leaves your machine.

**Extraction pipeline (priority order):**
1. **Vision LLM** (`qwen2.5vl:3b`) — reads PDF as images for best accuracy
2. **Text LLM** (`qwen2.5:3b`) — fallback using pdfplumber text extraction
3. **Regex** — final fallback if Ollama is unavailable

Ensure Ollama is running before starting the backend: `ollama serve`

---

## 📖 Project Structure
- **/backend**: FastAPI application, database models, and API routes.
- **/frontend**: React application with Vite, TailwindCSS, and TypeScript.
- **start.ps1**: Starts the backend and frontend for local development.
- **stop.ps1**: Stops all running services and frees ports 8000 and 5173.

## 🧪 Testing
To run backend tests:
```bash
cd backend
pytest
```

## 📬 API Documentation
Once the backend is running, you can access the interactive API docs at:
[http://localhost:8000/docs](http://localhost:8000/docs)
