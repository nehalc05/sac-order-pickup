import io
import uuid
from decimal import Decimal
from pathlib import Path

from pypdf import PdfReader

UPLOAD_DIR = Path(__file__).resolve().parents[1] / "uploads"
MAX_BYTES = 20 * 1024 * 1024
MAX_PAGES = 100
MIN_COPIES = 1
MAX_COPIES = 50
RATE_BW = Decimal("2.00")
RATE_COLOUR = Decimal("5.00")


class PrintingValidationError(ValueError):
    pass


def validate_pdf(data: bytes) -> int:
    if len(data) > MAX_BYTES:
        raise PrintingValidationError("File must be 20 MB or smaller.")
    if not data.startswith(b"%PDF-"):
        raise PrintingValidationError("File must be a PDF.")
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise PrintingValidationError("Encrypted PDFs are not accepted.")
        pages = len(reader.pages)
    except PrintingValidationError:
        raise
    except Exception:
        raise PrintingValidationError("The PDF could not be read.")
    if pages < 1:
        raise PrintingValidationError("The PDF has no pages.")
    if pages > MAX_PAGES:
        raise PrintingValidationError(f"PDFs may have at most {MAX_PAGES} pages.")
    return pages


def calculate_charge(pages: int, copies: int, colour: bool) -> tuple[Decimal, Decimal]:
    rate = RATE_COLOUR if colour else RATE_BW
    charge = rate * pages * copies
    return rate, charge.quantize(Decimal("0.01"))


def new_stored_name() -> str:
    return f"{uuid.uuid4().hex}.pdf"


def safe_original_name(name: str | None) -> str:
    base = Path(name or "document.pdf").name
    base = "".join(ch for ch in base if ch.isprintable())[:200]
    return base or "document.pdf"
