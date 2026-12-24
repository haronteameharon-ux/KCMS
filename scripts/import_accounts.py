#!/usr/bin/env python3
"""
KCMS account tool - creates logins straight in Supabase.

Use it for:
  * the very first school admin account (the admin page can't exist
    before someone can log in to it)
  * importing a long student list from a CSV file

Needs only Python 3 (no extra packages).

Setup: copy scripts/.env.example to scripts/.env and fill it in.
The service role key in .env is SECRET. Never upload it or put it in
the website.

Examples:
  python scripts/import_accounts.py school-admin --username admin --name "School Admin"
  python scripts/import_accounts.py students students.csv
  python scripts/import_accounts.py club-admin --club sport --username sport-admin
  python scripts/import_accounts.py club-admin --club mini-media-art --username media-admin --manages news

students.csv needs a header row. Columns:
  username,full_name,grade,password
password is optional - leave it empty and one is made up for you.
A file "<name>-logins.csv" is written with every username and password,
ready to print and hand out.
"""

import argparse
import csv
import getpass
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.request
from pathlib import Path

USERNAME_RE = re.compile(r"^[a-z0-9._-]{3,32}$")
# No 0/O or 1/l/I, so printed passwords are easy to read.
PASSWORD_CHARS = "abcdefghjkmnpqrstuvwxyz23456789"


def load_env():
    env_file = Path(__file__).with_name(".env")
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip().strip('"'))
    # SUPABASE_SERVICE_ROLE_KEY is the older name of the secret key.
    url = os.environ.get("SUPABASE_URL", "")
    key = os.environ.get("SUPABASE_SECRET_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key or "YOUR-" in url + key:
        if not sys.stdin.isatty():
            sys.exit("Fill in scripts/.env first (see scripts/.env.example).")
        url, key = ask_keys(env_file)
    return url.rstrip("/"), key, os.environ.get("EMAIL_DOMAIN", "kcms.school")


def clean_url(text):
    """https://abc.supabase.co from whatever was pasted; '' if it isn't one."""
    found = re.search(r"https://[a-z0-9-]+\.supabase\.co", text.strip(), re.I)
    return found.group(0).lower() if found else ""


def ask_keys(env_file):
    print("First time on this computer. Open your project on supabase.com and copy two things.\n")
    url = ""
    while not url:
        url = clean_url(input("1. Project URL (https://....supabase.co): "))
        if not url:
            print("   That is not a project URL. Copy it from Supabase: Connect.")
    key = ""
    while not key:
        key = input("2. Secret key (Settings > API Keys, starts with sb_secret_): ").strip().strip('"')
        if key.startswith("sb_publishable_"):
            print("   That is the publishable key. The secret key is needed here.")
            key = ""
        elif not key.startswith(("sb_secret_", "eyJ")):
            print("   That is not a secret key. It starts with sb_secret_")
            key = ""
    env_file.write_text(f"SUPABASE_URL={url}\nSUPABASE_SECRET_KEY={key}\nEMAIL_DOMAIN={os.environ.get('EMAIL_DOMAIN', 'kcms.school')}\n", encoding="utf-8")
    print("   Saved in scripts/.env. Keep that file private: never send it to anyone.\n")
    return url, key


def make_password(length=8):
    return "".join(secrets.choice(PASSWORD_CHARS) for _ in range(length))


def request(method, url, key, body=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"apikey": key, "Content-Type": "application/json"}
    if not key.startswith("sb_"):                    # the older keys go in both places
        headers["Authorization"] = f"Bearer {key}"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            text = res.read().decode()
            return json.loads(text) if text else None
    except urllib.error.HTTPError as e:
        detail = e.read().decode()
        try:
            detail = json.loads(detail).get("msg") or json.loads(detail).get("message") or detail
        except (ValueError, AttributeError):
            pass
        raise RuntimeError(detail) from None
    except urllib.error.URLError:
        raise RuntimeError("No answer from Supabase. Check the internet and the Project URL in scripts/.env.") from None


def create_user(base, key, domain, username, password, kind="student",
                full_name="", grade="", club_id=None, manages=None):
    username = username.strip().lower()
    if not USERNAME_RE.fullmatch(username):
        raise ValueError("username must be 3-32 characters: a-z, 0-9, dot, dash, underscore")
    if len(password) < 6:
        raise ValueError("password must be at least 6 characters")
    try:
        request("POST", f"{base}/auth/v1/admin/users", key, {
            "email": f"{username}@{domain}",
            "password": password,
            "email_confirm": True,
            "user_metadata": {"username": username, "full_name": full_name.strip(), "grade": grade.strip()},
            "app_metadata": {"kind": kind, "club_id": club_id, "manages": manages or []},
        })
    except RuntimeError as e:
        if re.search(r"already|exists|registered", str(e), re.I):
            raise ValueError(f'username "{username}" is already taken') from None
        raise


def cmd_school_admin(args, base, key, domain):
    if not args.username:
        args.username = input("Username for the school admin (for example admin): ").strip() or "admin"
    password = args.password
    while not password or len(password) < 6:
        password = getpass.getpass("Password, at least 6 characters (nothing shows while you type): ")
    create_user(base, key, domain, args.username, password, kind="school_admin", full_name=args.name)
    print(f"School admin '{args.username.lower()}' created. Log in on the website with it.")


def cmd_club_admin(args, base, key, domain):
    clubs = request("GET", f"{base}/rest/v1/clubs?select=id,name&slug=eq.{args.club}", key)
    if not clubs:
        sys.exit(f"No club with the web address name '{args.club}'.")
    password = args.password or make_password()
    manages = [m.strip() for m in (args.manages or "").split(",") if m.strip()]
    create_user(base, key, domain, args.username, password, kind="club_admin",
                full_name=args.name or f"{clubs[0]['name']} admin", club_id=clubs[0]["id"], manages=manages)
    print(f"Club admin for {clubs[0]['name']} created.\n  username: {args.username.lower()}\n  password: {password}")


def read_students(path):
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or "username" not in [h.strip().lower() for h in reader.fieldnames]:
            sys.exit("The CSV needs a header row with at least a 'username' column.")
        rows = []
        for raw in reader:
            row = {k.strip().lower(): (v or "").strip() for k, v in raw.items() if k}
            if row.get("username"):
                rows.append(row)
        return rows


def cmd_students(args, base, key, domain):
    rows = read_students(args.csv_file)
    if not rows:
        sys.exit("No students found in the file.")
    out_path = Path(args.csv_file).with_name(Path(args.csv_file).stem + "-logins.csv")
    created = failed = 0
    with open(out_path, "w", newline="", encoding="utf-8") as out:
        writer = csv.writer(out)
        writer.writerow(["full_name", "grade", "username", "password", "result"])
        for row in rows:
            password = row.get("password") or make_password()
            try:
                create_user(base, key, domain, row["username"], password,
                            full_name=row.get("full_name", ""), grade=row.get("grade", ""))
                writer.writerow([row.get("full_name", ""), row.get("grade", ""),
                                 row["username"].lower(), password, "created"])
                created += 1
                print(f"  ok      {row['username']}")
            except (ValueError, RuntimeError) as e:
                writer.writerow([row.get("full_name", ""), row.get("grade", ""),
                                 row["username"].lower(), "", f"FAILED: {e}"])
                failed += 1
                print(f"  failed  {row['username']}: {e}")
    print(f"\n{created} created, {failed} failed. Logins saved to {out_path}")
    print("Keep that file private - it contains passwords.")


def main():
    parser = argparse.ArgumentParser(description="Create KCMS accounts.")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("school-admin", help="create a school admin account")
    p.add_argument("--username", help="leave out to be asked")
    p.add_argument("--password", help="leave out to type it privately")
    p.add_argument("--name", default="School Admin")
    p.set_defaults(func=cmd_school_admin)

    p = sub.add_parser("club-admin", help="create a club admin account")
    p.add_argument("--club", required=True, help="the club's web address name, e.g. sport")
    p.add_argument("--username", required=True)
    p.add_argument("--password", help="leave out to make one up")
    p.add_argument("--name", default="")
    p.add_argument("--manages", help="features this login runs, e.g. news or showcase,contests (default: all)")
    p.set_defaults(func=cmd_club_admin)

    p = sub.add_parser("students", help="import students from a CSV file")
    p.add_argument("csv_file")
    p.set_defaults(func=cmd_students)

    args = parser.parse_args()
    base, key, domain = load_env()
    try:
        args.func(args, base, key, domain)
    except (ValueError, RuntimeError) as e:
        sys.exit(f"Error: {e}")


if __name__ == "__main__":
    main()
