## SAF Compliance Platform Backend

- **Framework**: FastAPI
- **Database**: PostgreSQL via SQLAlchemy
- **Purpose**: Manage SAF Deliveries, Purchase Contracts, and Certificates (PoS/PoC) for FuelEU Aviation compliance.

### Quick start

1. Create a PostgreSQL database and user, then set `DATABASE_URL`:

```bash
export DATABASE_URL="postgresql+psycopg2://saf_user:saf_password@localhost:5432/saf_platform"
```

2. Install dependencies:

```bash
pip install -r backend/requirements.txt
```

3. Create tables (simple MVP):

```python
from app.db.base import Base
from app.db.session import engine
from app.db.models import *  # noqa

Base.metadata.create_all(bind=engine)
```

4. Run the API:

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

