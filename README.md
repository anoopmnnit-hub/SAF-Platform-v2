# SAF Compliance Platform

A comprehensive platform for managing SAF (Sustainable Aviation Fuel) Deliveries, Purchase Contracts, and Certificates (PoS/PoC) to support FuelEU Aviation compliance.

---

## 🚀 Quick Start (macOS)

The easiest way to get everything running is to use the provided startup script.

1. **Open Terminal** in the project root directory.
2. **Make the script executable** (first time only):
   ```bash
   chmod +x start.sh stop.sh
   ```
3. **Run the startup script:**
   ```bash
   ./start.sh
   ```

This script will automatically:
- Install & start **PostgreSQL** via Homebrew (if not already installed)
- Create the `saf_user` database user and `saf_platform` database
- Create a Python virtual environment (`backend/venv`)
- Install all backend Python dependencies
- Initialise the database tables
- Install all frontend Node dependencies (`node_modules`)
- Launch the **Backend (FastAPI)** on http://localhost:8000
- Launch the **Frontend (React/Vite)** on http://localhost:5173
- API Docs are available at http://localhost:8000/docs

Logs are written to `backend.log` and `frontend.log` in the project root.

---

## 🛑 Stopping the Platform

To stop all running services and free ports 8000 (backend) and 5173 (frontend):

```bash
./stop.sh
```

This will:
- Kill any process listening on **port 8000** (uvicorn / FastAPI backend)
- Kill any process listening on **port 5173** (Vite / React frontend)
- Clean up PID tracking files

---

## 🚀 Quick Start (Windows)

1. **Open PowerShell** in the project root directory.
2. **Run the startup script:**
   ```powershell
   .\start.ps1
   ```

To stop:
```powershell
.\stop.ps1
```

---

## 🛠️ Manual Setup

If you prefer to set things up manually, follow these steps:

### 1. Prerequisites

| Tool | macOS | Windows |
|---|---|---|
| **Python 3.10+** | `brew install python` | python.org |
| **Node.js 18+** | `brew install node` | nodejs.org |
| **PostgreSQL** | `brew install postgresql@15` | postgresql.org |
| **Ollama** (optional, for AI extraction) | [ollama.com](https://ollama.com) | [ollama.com](https://ollama.com) |

After installing Ollama, pull the required model:
```bash
ollama pull qwen2.5:3b
```

### 2. Backend Setup (macOS)

```bash
# 1. Start PostgreSQL
brew services start postgresql@15
export PATH="/opt/homebrew/opt/postgresql@15/bin:$PATH"

# 2. Create DB user and database
psql postgres -c "CREATE USER saf_user WITH PASSWORD 'saf_password';"
psql postgres -c "CREATE DATABASE saf_platform OWNER saf_user;"

# 3. Set up Python environment
cd backend
python3 -m venv venv
source venv/bin/activate

# 4. Install dependencies
pip install -r requirements.txt

# 5. (Optional) Copy env file
cp .env.example .env

# 6. Initialise database tables
python create_tables.py

# 7. Start the API server
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### 3. Frontend Setup

```bash
cd frontend
npm install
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

```
SAF-Platform/
├── backend/          # FastAPI application, database models, API routes
│   ├── app/
│   ├── requirements.txt
│   ├── .env.example  # Copy to .env for local config
│   └── create_tables.py
├── frontend/         # React + Vite + TypeScript + TailwindCSS
├── start.sh          # macOS/Linux: starts all services
├── stop.sh           # macOS/Linux: stops all services
├── start.ps1         # Windows: starts all services
└── stop.ps1          # Windows: stops all services
```

---

## 🧪 Testing

To run backend tests:

```bash
cd backend
source venv/bin/activate   # macOS
# or: .\venv\Scripts\Activate.ps1  (Windows)
pytest
```

---

## 📬 API Documentation

Once the backend is running, access the interactive API docs at:
[http://localhost:8000/docs](http://localhost:8000/docs)

Redoc alternative: [http://localhost:8000/redoc](http://localhost:8000/redoc)
