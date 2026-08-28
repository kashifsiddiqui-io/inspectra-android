"""Oculus profile-photo and username service.

Run locally:
    python -m venv .venv
    source .venv/bin/activate
    pip install -r requirements.txt
    uvicorn main:app --reload --port 8000
"""

from __future__ import annotations

import io
import json
import re
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError

APP_DIR = Path(__file__).resolve().parent
STORAGE_DIR = APP_DIR / "storage"
USER_PHOTOS_DIR = STORAGE_DIR / "users"
GROUP_PHOTOS_DIR = STORAGE_DIR / "groups"
USERNAME_FILE = STORAGE_DIR / "usernames.json"
MAX_UPLOAD_BYTES = 10 * 1024 * 1024
AVATAR_SIZE = 512
USERNAME_PATTERN = re.compile(r"^[a-z0-9_]{3,24}$")
SAFE_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")

for folder in (USER_PHOTOS_DIR, GROUP_PHOTOS_DIR):
    folder.mkdir(parents=True, exist_ok=True)

if not USERNAME_FILE.exists():
    USERNAME_FILE.write_text("{}", encoding="utf-8")

app = FastAPI(title="Oculus Profile Media Service")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
app.mount("/media", StaticFiles(directory=STORAGE_DIR), name="media")


def clean_username(value: str) -> str:
    return value.strip().lower()


def assert_safe_id(value: str, field_name: str) -> None:
    if not SAFE_ID_PATTERN.fullmatch(value):
        raise HTTPException(400, f"Invalid {field_name}.")


def load_usernames() -> dict[str, str]:
    try:
        return json.loads(USERNAME_FILE.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise HTTPException(500, "Username store is invalid.") from error


def save_usernames(usernames: dict[str, str]) -> None:
    temporary = USERNAME_FILE.with_suffix(".tmp")
    temporary.write_text(json.dumps(usernames, indent=2, sort_keys=True), encoding="utf-8")
    temporary.replace(USERNAME_FILE)


async def crop_and_save_photo(
    file: UploadFile,
    destination: Path,
    crop_x: int | None,
    crop_y: int | None,
    crop_size: int | None,
) -> None:
    if file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(415, "Use a JPG, PNG, or WebP image.")

    raw = await file.read()
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Image must be between 1 byte and 10 MB.")

    try:
        source = Image.open(io.BytesIO(raw))
        source = ImageOps.exif_transpose(source).convert("RGB")
    except (UnidentifiedImageError, OSError) as error:
        raise HTTPException(400, "The uploaded file is not a usable image.") from error

    width, height = source.size
    if crop_x is None or crop_y is None or crop_size is None:
        # Default: center square, matching a WhatsApp-style profile crop.
        size = min(width, height)
        left = (width - size) // 2
        top = (height - size) // 2
    else:
        if crop_size <= 0 or crop_x < 0 or crop_y < 0 or crop_x + crop_size > width or crop_y + crop_size > height:
            raise HTTPException(400, "Crop must be a square inside the uploaded image.")
        left, top, size = crop_x, crop_y, crop_size

    avatar = source.crop((left, top, left + size, top + size))
    avatar = avatar.resize((AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS)
    avatar.save(destination, "WEBP", quality=88, method=6)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "oculus-profile-media"}


@app.get("/v1/usernames/{username}/availability")
def username_availability(username: str) -> dict[str, bool | str]:
    username = clean_username(username)
    valid = bool(USERNAME_PATTERN.fullmatch(username))
    usernames = load_usernames()
    return {"username": username, "valid": valid, "available": valid and username not in usernames}


@app.post("/v1/users/{user_id}/profile")
async def save_user_profile(
    user_id: str,
    username: str = Form(...),
    photo: UploadFile = File(...),
    crop_x: int | None = Form(None),
    crop_y: int | None = Form(None),
    crop_size: int | None = Form(None),
) -> dict[str, str]:
    """Reserve username and save one 512 x 512 square public avatar.

    In production, get user_id from a verified Google/session token rather than
    accepting it directly from the client.
    """
    assert_safe_id(user_id, "user id")
    username = clean_username(username)
    if not USERNAME_PATTERN.fullmatch(username):
        raise HTTPException(400, "Username must be 3-24 lowercase letters, numbers, or underscores.")

    usernames = load_usernames()
    owner = usernames.get(username)
    if owner and owner != user_id:
        raise HTTPException(409, "That username is already taken.")

    for existing_name, existing_owner in list(usernames.items()):
        if existing_owner == user_id and existing_name != username:
            del usernames[existing_name]
    usernames[username] = user_id
    await crop_and_save_photo(photo, USER_PHOTOS_DIR / f"{user_id}.webp", crop_x, crop_y, crop_size)
    save_usernames(usernames)
    return {"username": username, "photo_url": f"/media/users/{user_id}.webp"}


@app.post("/v1/groups/{group_id}/photo")
async def save_group_photo(
    group_id: str,
    photo: UploadFile = File(...),
    crop_x: int | None = Form(None),
    crop_y: int | None = Form(None),
    crop_size: int | None = Form(None),
) -> dict[str, str]:
    """Save one square WhatsApp-style group photo (admin authorization comes later)."""
    assert_safe_id(group_id, "group id")
    await crop_and_save_photo(photo, GROUP_PHOTOS_DIR / f"{group_id}.webp", crop_x, crop_y, crop_size)
    return {"photo_url": f"/media/groups/{group_id}.webp"}
