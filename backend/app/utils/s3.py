"""
app/utils/s3.py
---------------
Thin wrapper around boto3 for S3 file operations.

Design principles:
  - Graceful degradation: if S3 is not configured (no bucket name / credentials),
    all operations are no-ops and the app continues with local file paths.
  - Single responsibility: upload, presigned URL, delete. Nothing else.
  - Used identically for certificates (PDFs) and spreadsheets (deliveries/suppliers).

Usage example::

    from app.utils.s3 import S3Client
    s3 = S3Client()
    s3_url = s3.upload_file("/tmp/cert.pdf", "certificates/2026-04-08/cert.pdf")
    # Returns None if S3 not configured; returns S3 URL string otherwise
"""

from __future__ import annotations

import logging
import os
from typing import Optional

logger = logging.getLogger(__name__)


class S3Client:
    """
    Lazy-initialised boto3 S3 client.

    The client is only created if ``S3_BUCKET_NAME`` is set. All public
    methods silently return ``None`` / ``False`` when S3 is unconfigured,
    so the rest of the app never needs to guard on S3 availability.
    """

    def __init__(self) -> None:
        from app.core.config import get_settings
        self._settings = get_settings()
        self._client = None  # created lazily

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    @property
    def enabled(self) -> bool:
        """True when an S3 bucket name is configured."""
        return bool(self._settings.S3_BUCKET_NAME)

    def upload_file(
        self,
        local_path: str,
        s3_key: str,
        content_type: str = "application/octet-stream",
    ) -> Optional[str]:
        """
        Upload a local file to S3 and return its public-style URL string.

        Parameters
        ----------
        local_path:
            Absolute path to the file on disk.
        s3_key:
            Destination key inside the S3 bucket (e.g. ``"certificates/2026/file.pdf"``).
        content_type:
            MIME type stored as metadata on the S3 object.

        Returns
        -------
        str | None
            The S3 object URL (``s3://<bucket>/<key>``) on success, or
            ``None`` if S3 is not configured or the upload fails.
        """
        if not self.enabled:
            logger.debug("[S3] Not configured — skipping upload of %s", local_path)
            return None

        try:
            client = self._get_client()
            client.upload_file(
                Filename=local_path,
                Bucket=self._settings.S3_BUCKET_NAME,
                Key=s3_key,
                ExtraArgs={"ContentType": content_type},
            )
            s3_url = f"s3://{self._settings.S3_BUCKET_NAME}/{s3_key}"
            logger.info("[S3] Uploaded %s → %s", local_path, s3_url)
            return s3_url
        except Exception as exc:  # noqa: BLE001
            logger.error("[S3] Upload failed for %s: %s", local_path, exc)
            return None

    def generate_presigned_url(
        self,
        s3_key: str,
        expiry_seconds: int = 3600,
    ) -> Optional[str]:
        """
        Generate a time-limited presigned HTTPS URL for downloading an S3 object.

        Parameters
        ----------
        s3_key:
            The key of the object inside the S3 bucket.
        expiry_seconds:
            URL validity window (default 1 hour).

        Returns
        -------
        str | None
            The presigned HTTPS URL, or ``None`` if S3 is not configured / fails.
        """
        if not self.enabled:
            return None

        try:
            client = self._get_client()
            url = client.generate_presigned_url(
                "get_object",
                Params={"Bucket": self._settings.S3_BUCKET_NAME, "Key": s3_key},
                ExpiresIn=expiry_seconds,
            )
            return url
        except Exception as exc:  # noqa: BLE001
            logger.error("[S3] Presigned URL generation failed for %s: %s", s3_key, exc)
            return None

    def delete_object(self, s3_key: str) -> bool:
        """
        Delete an object from S3.

        Returns
        -------
        bool
            ``True`` on success, ``False`` if not configured or an error occurs.
        """
        if not self.enabled:
            return False

        try:
            client = self._get_client()
            client.delete_object(Bucket=self._settings.S3_BUCKET_NAME, Key=s3_key)
            logger.info("[S3] Deleted s3://%s/%s", self._settings.S3_BUCKET_NAME, s3_key)
            return True
        except Exception as exc:  # noqa: BLE001
            logger.error("[S3] Delete failed for %s: %s", s3_key, exc)
            return False

    def key_from_s3_url(self, s3_url: str) -> Optional[str]:
        """Extract the S3 key from an ``s3://bucket/key`` URL string."""
        prefix = f"s3://{self._settings.S3_BUCKET_NAME}/"
        if s3_url and s3_url.startswith(prefix):
            return s3_url[len(prefix):]
        return None

    def download_fileobj(self, s3_key: str) -> Optional[bytes]:
        """Download an object from S3 and return its contents as bytes."""
        if not self.enabled:
            return None
        import io
        try:
            client = self._get_client()
            buf = io.BytesIO()
            client.download_fileobj(self._settings.S3_BUCKET_NAME, s3_key, buf)
            return buf.getvalue()
        except Exception as exc: # noqa: BLE001
            logger.error("[S3] Download failed for %s: %s", s3_key, exc)
            return None

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _get_client(self):
        """Lazily create and cache the boto3 S3 client."""
        if self._client is None:
            import boto3
            kwargs: dict = {"region_name": self._settings.AWS_REGION}
            # Use explicit keys if provided; otherwise fall back to IAM role / env
            if self._settings.AWS_ACCESS_KEY_ID:
                kwargs["aws_access_key_id"] = self._settings.AWS_ACCESS_KEY_ID
            if self._settings.AWS_SECRET_ACCESS_KEY:
                kwargs["aws_secret_access_key"] = self._settings.AWS_SECRET_ACCESS_KEY
            self._client = boto3.client("s3", **kwargs)
        return self._client


# ---------------------------------------------------------------------------
# Module-level helpers
# ---------------------------------------------------------------------------

def build_s3_key(folder: str, local_path: str) -> str:
    """
    Build a clean S3 key from an upload folder and an absolute local path.

    Example::

        build_s3_key("certificates", "/abs/path/uploads/2026-04-08/14-30-00_cert.pdf")
        # → "certificates/2026-04-08/14-30-00_cert.pdf"
    """
    filename = os.path.basename(local_path)
    # Keep the date sub-directory that build_upload_path() created
    parent = os.path.basename(os.path.dirname(local_path))
    return f"{folder}/{parent}/{filename}"
