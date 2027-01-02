import json
import os
import sys
import urllib.error
import urllib.request


def main() -> None:
    access_token = os.environ["X_ACCESS_TOKEN"]
    text = os.environ["POST_TEXT"]
    raw_media_ids = os.environ.get("MEDIA_IDS", "").strip()

    payload: dict = {"text": text}
    if raw_media_ids:
        media_ids = [mid.strip() for mid in raw_media_ids.split(",") if mid.strip()]
        if media_ids:
            payload["media"] = {"media_ids": media_ids}

    tweet_url = "".join(["https://", "api.", "x.com", "/2/tweets"])
    req = urllib.request.Request(
        tweet_url,
        data=json.dumps(payload).encode(),
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req) as res:
            result = json.loads(res.read().decode())
    except urllib.error.HTTPError as e:
        print(f"HTTP Error {e.code}: {e.read().decode()}", file=sys.stderr)
        sys.exit(1)

    tweet_id = result.get("data", {}).get("id", "")
    github_output = os.environ.get("GITHUB_OUTPUT")
    if github_output and tweet_id:
        with open(github_output, "a") as f:
            f.write(f"tweet_id={tweet_id}\n")

    print("Posted successfully:", result)


if __name__ == "__main__":
    main()
