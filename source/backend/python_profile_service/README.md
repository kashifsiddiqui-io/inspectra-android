# Oculus Python profile service

This service gives user accounts and group chats a strict WhatsApp-style square image area:

- accepts JPG, PNG, and WebP photos up to 10 MB;
- corrects phone-photo rotation;
- crops to a square (center crop by default, or an exact crop from the UI);
- saves one optimized `512 x 512` WebP image for each user or group;
- validates and reserves public usernames: lowercase letters, numbers, and `_`, 3-24 characters.

## Start

```bash
cd backend/python_profile_service
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

The API runs at `http://localhost:8000`; its interactive test page is at `/docs`.

## Endpoints

- `GET /v1/usernames/{username}/availability`
- `POST /v1/users/{user_id}/profile` — multipart fields: `username`, `photo`, optional `crop_x`, `crop_y`, `crop_size`
- `POST /v1/groups/{group_id}/photo` — multipart fields: `photo`, optional crop fields

For the demo, `user_id` comes from the request path. Before deploying, replace that with the verified user ID from Gmail/Google authentication and ensure only group admins can call the group-photo endpoint.
