## SAF Compliance Platform Backend

- **Framework**: FastAPI
- **Database**: PostgreSQL via SQLAlchemy
- **Purpose**: Manage SAF Deliveries, Purchase Contracts, and Certificates (PoS/PoC) for FuelEU Aviation compliance.

---

### Quick Start (macOS)

> **Prerequisite:** Python 3.10+, Homebrew installed.

1. From the **project root**, run the startup script (it handles everything):

   ```bash
   ./start.sh
   ```

   The script will automatically:
   - Install PostgreSQL via Homebrew if needed and start the service
   - Create the `saf_user` and `saf_platform` database
   - Create a Python virtual environment inside `backend/venv`
   - Install all dependencies
   - Run `create_tables.py` to initialise the schema
   - Launch the API on **http://localhost:8000**
   - API docs available at **http://localhost:8000/docs**

---

### Manual Setup (macOS)

1. **Install & start PostgreSQL:**

   ```bash
   brew install postgresql@18
   brew services start postgresql@18
   export PATH="/opt/homebrew/opt/postgresql@18/bin:$PATH"
   ```

2. **Create the database user and database:**

   ```bash
   psql postgres -c "CREATE USER saf_user WITH PASSWORD 'saf_password';"
   psql postgres -c "CREATE DATABASE saf_platform OWNER saf_user;"
   ```

3. **Configure the environment** — copy `.env.example` to `.env`:

   ```bash
   cp backend/.env.example backend/.env
   # Edit backend/.env if you need different credentials
   ```

4. **Create and activate a virtual environment:**

   ```bash
   cd backend
   python3 -m venv venv
   source venv/bin/activate          # macOS / Linux
   ```

5. **Install dependencies:**

   ```bash
   pip install -r requirements.txt
   ```

6. **Initialise tables:**

   ```bash
   python create_tables.py
   ```

7. **Run the API:**

   ```bash
   uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```

   API docs: [http://localhost:8000/docs](http://localhost:8000/docs)

---

### Environment Variables

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg2://saf_user:saf_password@localhost:5432/saf_platform` | PostgreSQL connection string |

Copy `backend/.env.example` to `backend/.env` to configure locally.

---

### Notes for macOS

- `psycopg2-binary` works on both Apple Silicon (M1/M2/M3) and Intel Macs.
- If you are on Apple Silicon and see build errors with `psycopg2`, ensure Homebrew's PostgreSQL is on your `PATH` (the script does this automatically).
- Ollama is optional (for AI certificate extraction). Install from [https://ollama.com](https://ollama.com) and run `ollama pull qwen2.5:3b`.
