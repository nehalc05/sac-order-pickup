import io
import os
from datetime import datetime, timezone
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://sac_user:sac_local_password@localhost:5432/sac_test",
)

os.environ["DATABASE_URL"] = TEST_DATABASE_URL

from app import db as app_db  # noqa: E402
from app.db import Base  # noqa: E402
from app.main import app  # noqa: E402
from app import models  # noqa: E402,F401
from app import printing  # noqa: E402
from app.auth import create_session, hash_password  # noqa: E402
from app.models import PrintJob, User  # noqa: E402

test_engine = create_engine(TEST_DATABASE_URL, pool_pre_ping=True)
TestSessionLocal = sessionmaker(bind=test_engine, autoflush=False, expire_on_commit=False)


def override_get_db():
    db = TestSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[app_db.get_db] = override_get_db


@pytest.fixture(autouse=True)
def fresh_tables():
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    yield


@pytest.fixture(autouse=True)
def temp_uploads(tmp_path, monkeypatch):
    monkeypatch.setattr(printing, "UPLOAD_DIR", tmp_path)
    yield tmp_path


@pytest.fixture
def client():
    return TestClient(app)


def make_pdf(pages: int = 1) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=612, height=792)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def register_user(email="asha@example.com"):
    client = TestClient(app)
    with TestSessionLocal() as db:
        user = User(
            full_name="Asha Verma",
            email=email.lower(),
            password_hash=None,
            role="student",
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        raw_token, csrf_token = create_session(db, user.id, datetime.now(timezone.utc))
    client.cookies.set("sac_session", raw_token)
    return client, csrf_token


def upload_pdf(client, csrf, data=None, filename="notes.pdf", copies="1", colour="false"):
    if data is None:
        data = make_pdf(1)
    headers = {}
    if csrf is not None:
        headers["X-CSRF-Token"] = csrf
    return client.post(
        "/api/print-jobs",
        files={"file": (filename, data, "application/pdf")},
        data={"copies": copies, "colour": colour},
        headers=headers,
    )


def test_upload_one_page_black_and_white_two_copies_returns_201():
    student, csrf = register_user()
    response = upload_pdf(student, csrf, copies="2", colour="false")
    assert response.status_code == 201
    body = response.json()
    assert body["page_count"] == 1
    assert body["copies"] == 2
    assert body["colour"] is False
    assert body["unit_rate"] == "2.00"
    assert body["charge"] == "4.00"


def test_upload_three_page_colour_one_copy_returns_15():
    student, csrf = register_user()
    response = upload_pdf(
        student,
        csrf,
        data=make_pdf(3),
        copies="1",
        colour="true",
    )
    assert response.status_code == 201
    body = response.json()
    assert body["page_count"] == 3
    assert body["colour"] is True
    assert body["unit_rate"] == "5.00"
    assert body["charge"] == "15.00"


def test_non_pdf_returns_422_with_file_detail_and_traversal_name_is_stripped(temp_uploads):
    student, csrf = register_user()

    bad = upload_pdf(student, csrf, data=b"this is not a pdf", filename="notes.pdf")
    assert bad.status_code == 422
    body = bad.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert any(detail["field"] == "file" for detail in body["error"]["details"])

    escaped = upload_pdf(
        student,
        csrf,
        data=make_pdf(1),
        filename="../../evil.pdf",
        copies="1",
        colour="false",
    )
    assert escaped.status_code == 201
    assert escaped.json()["original_filename"] == "evil.pdf"
    with TestSessionLocal() as db:
        row = db.query(PrintJob).order_by(PrintJob.id.desc()).first()
        assert row.original_filename == "evil.pdf"
        assert (temp_uploads / row.stored_name).is_file()


def test_pdf_with_101_pages_returns_422():
    student, csrf = register_user()
    response = upload_pdf(student, csrf, data=make_pdf(101))
    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert any(detail["field"] == "file" for detail in body["error"]["details"])


def test_file_over_20_mb_returns_422():
    student, csrf = register_user()
    oversized = b"%PDF-" + b"0" * (20 * 1024 * 1024 + 1)
    response = upload_pdf(student, csrf, data=oversized)
    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert any(detail["field"] == "file" for detail in body["error"]["details"])


def test_invalid_copies_returns_422():
    student, csrf = register_user()
    too_few = upload_pdf(student, csrf, copies="0")
    assert too_few.status_code == 422
    assert too_few.json()["error"]["code"] == "VALIDATION_ERROR"

    too_many = upload_pdf(student, csrf, copies="51")
    assert too_many.status_code == 422
    assert too_many.json()["error"]["code"] == "VALIDATION_ERROR"


def test_upload_without_csrf_header_returns_403_and_no_row_stored():
    student, csrf = register_user()
    response = upload_pdf(student, None, copies="1", colour="false")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    with TestSessionLocal() as db:
        assert db.query(PrintJob).count() == 0


def test_upload_without_session_returns_401():
    anonymous = TestClient(app)
    response = upload_pdf(anonymous, "anything", copies="1", colour="false")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "NOT_AUTHENTICATED"


def test_list_shows_only_own_jobs_and_total_is_sum_of_charges():
    first, first_csrf = register_user("first@example.com")
    second, second_csrf = register_user("second@example.com")

    first_job_1 = upload_pdf(first, first_csrf, copies="2", colour="false").json()
    first_job_2 = upload_pdf(first, first_csrf, copies="1", colour="true").json()
    second_job = upload_pdf(second, second_csrf, copies="3", colour="false").json()

    response = first.get("/api/print-jobs")
    assert response.status_code == 200
    body = response.json()
    assert {item["id"] for item in body["items"]} == {first_job_1["id"], first_job_2["id"]}
    assert all(item["id"] != second_job["id"] for item in body["items"])
    assert body["total"] == "9.00"
    assert Decimal(body["total"]) == sum(
        (Decimal(item["charge"]) for item in body["items"]), Decimal("0.00")
    )


def test_file_written_under_random_name_not_original():
    student, csrf = register_user()
    pdf = make_pdf(1)
    response = upload_pdf(student, csrf, data=pdf, filename="notes.pdf")
    assert response.status_code == 201
    job_id = response.json()["id"]

    with TestSessionLocal() as db:
        row = db.get(PrintJob, job_id)
        assert row.stored_name != "notes.pdf"
        assert row.stored_name.endswith(".pdf")
        stored_path = printing.UPLOAD_DIR / row.stored_name
        assert stored_path.is_file()
        assert stored_path.read_bytes() == pdf
        assert not (printing.UPLOAD_DIR / "notes.pdf").exists()


def test_delete_removes_row_and_file_and_other_student_gets_404():
    first, first_csrf = register_user("first@example.com")
    second, second_csrf = register_user("second@example.com")
    pdf = make_pdf(1)
    uploaded = upload_pdf(first, first_csrf, data=pdf, filename="notes.pdf")
    assert uploaded.status_code == 201
    job_id = uploaded.json()["id"]

    with TestSessionLocal() as db:
        row = db.get(PrintJob, job_id)
        stored_path = printing.UPLOAD_DIR / row.stored_name
        assert stored_path.is_file()

    other_delete = second.delete(
        f"/api/print-jobs/{job_id}",
        headers={"X-CSRF-Token": second_csrf},
    )
    assert other_delete.status_code == 404
    assert other_delete.json()["error"]["code"] == "NOT_FOUND"
    with TestSessionLocal() as db:
        assert db.get(PrintJob, job_id) is not None
    assert stored_path.is_file()

    response = first.delete(
        f"/api/print-jobs/{job_id}",
        headers={"X-CSRF-Token": first_csrf},
    )
    assert response.status_code == 200
    assert response.json() == {"items": [], "total": "0.00"}
    with TestSessionLocal() as db:
        assert db.get(PrintJob, job_id) is None
    assert not stored_path.exists()


def test_student_calling_file_download_gets_403():
    student, csrf = register_user()
    uploaded = upload_pdf(student, csrf, data=make_pdf(1), filename="notes.pdf")
    assert uploaded.status_code == 201
    job_id = uploaded.json()["id"]

    response = student.get(f"/api/print-jobs/{job_id}/file")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"


def test_operator_downloads_pdf_with_200_application_pdf():
    with TestSessionLocal() as db:
        operator_user = User(
            full_name="Operator",
            email="operator@example.com",
            password_hash=hash_password("operator-password"),
            role="operator",
        )
        db.add(operator_user)
        db.commit()

    student, csrf = register_user()
    pdf = make_pdf(1)
    uploaded = upload_pdf(student, csrf, data=pdf, filename="notes.pdf")
    assert uploaded.status_code == 201
    job_id = uploaded.json()["id"]

    operator = TestClient(app)
    login = operator.post(
        "/api/auth/login",
        json={"email": "operator@example.com", "password": "operator-password"},
    )
    assert login.status_code == 200

    response = operator.get(f"/api/print-jobs/{job_id}/file")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/pdf")
    assert response.content == pdf
