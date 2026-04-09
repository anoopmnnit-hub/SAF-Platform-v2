
import sqlalchemy
from sqlalchemy import create_engine, text
from app.db.base import Base
from app.db.session import engine
from app.db import models  # noqa: F401 – registers all models

DATABASE_URL = "postgresql://saf_user:saf_password@localhost/saf_platform"

def sync_certificates_table():
    try:
        # Create engine with the same URL as the app
        temp_engine = create_engine(DATABASE_URL)
        
        with temp_engine.connect() as conn:
            print("Dropping 'certificates' table (old schema)...")
            conn.execute(text("DROP TABLE IF EXISTS certificates CASCADE"))
            conn.commit()
            print("✓ Table dropped.")

        print("Recreating 'certificates' table (new 55-field schema)...")
        # Use SQLAlchemy's create_all to create the table based on the model
        Base.metadata.create_all(bind=temp_engine)
        print("✓ Table recreated successfully.")
        
    except Exception as e:
        print(f"Error during synchronization: {e}")

if __name__ == "__main__":
    sync_certificates_table()
