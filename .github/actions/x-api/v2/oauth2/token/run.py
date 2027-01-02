import base64
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request


def main() -> None:
    client_id = os.environ["X_CLIENT_ID"]
    client_secret = os.environ["X_CLIENT_SECRET"]
    refresh_token = os.environ["X_REFRESH_TOKEN"]

    auth_header = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
    token_data = urllib.parse.urlencode({
        "refresh_token": refresh_token,
        "grant_type": "refresh_token",
    }).encode()

    token_url = "".join(["https://", "api.", "x.com", "/2/oauth2/token"])
    req = urllib.request.Request(
        token_url,
        data=token_data,
        headers={
            "Authorization": f"Basic {auth_header}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req) as res:
            tokens = json.loads(res.read().decode())
    except urllib.error.HTTPError as e:
        print(f"HTTP Error {e.code}: {e.read().decode()}", file=sys.stderr)
        sys.exit(1)

    access_token = tokens["access_token"]
    new_refresh_token = tokens["refresh_token"]

    print(f"::add-mask::{access_token}")
    print(f"::add-mask::{new_refresh_token}")

    github_output = os.environ.get("GITHUB_OUTPUT")
    if github_output:
        with open(github_output, "a") as f:
            f.write(f"access_token={access_token}\n")
            f.write(f"new_refresh_token={new_refresh_token}\n")


if __name__ == "__main__":
    main()
