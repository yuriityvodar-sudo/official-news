"""Put an Android build (AAB) of Outer News on a Google Play track.

    VALIDATE=1 python3 store/play/upload.py alpha app-release.aab "1.0.1 (3)" "What's new"

VALIDATE=1 is a dry run: Google checks the whole change, then it is thrown away.
Without it the change is committed; with STATUS=completed (the default) Google
reviews it and gives it to the track's testers, with STATUS=draft nothing is sent.
Read Play Console > Publishing overview > Submission activity before and after.
The key is ~/.officialnews/play-service-account.json (docs/setup.md), never printed.
"""
import base64, json, os, subprocess, sys, tempfile, time, urllib.error, urllib.request

PKG = "com.officialnews.app"
BASE = "https://androidpublisher.googleapis.com"
API = f"{BASE}/androidpublisher/v3/applications/{PKG}"
UPLOAD = f"{BASE}/upload/androidpublisher/v3/applications/{PKG}"
SCOPE = "https://www.googleapis.com/auth/androidpublisher"


def token():
    with open(os.path.expanduser("~/.officialnews/play-service-account.json")) as f:
        key = json.load(f)
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=")
    now = int(time.time())
    claims = {"iss": key["client_email"], "scope": SCOPE, "aud": key["token_uri"], "iat": now, "exp": now + 3600}
    body = b64(json.dumps({"alg": "RS256", "typ": "JWT"}).encode()) + b"." + b64(json.dumps(claims).encode())
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "k.pem")
        fd = os.open(path, os.O_WRONLY | os.O_CREAT, 0o600)
        os.write(fd, key["private_key"].encode())
        os.close(fd)
        sig = subprocess.run(["openssl", "dgst", "-sha256", "-sign", path], input=body, capture_output=True, check=True).stdout
    data = b"grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + body + b"." + b64(sig)
    return json.load(urllib.request.urlopen(urllib.request.Request(key["token_uri"], data=data)))["access_token"]


def main():
    track, aab, name, notes = sys.argv[1:5]
    status = os.environ.get("STATUS", "completed")
    if track == "production":
        sys.exit("production is not sent from here")
    auth = token()

    def call(method, url, body=None, raw=None):
        data = raw if raw is not None else json.dumps(body).encode() if body is not None else None
        ctype = "application/octet-stream" if raw is not None else "application/json"
        req = urllib.request.Request(url, data=data, method=method, headers={"Authorization": "Bearer " + auth, "Content-Type": ctype})
        try:
            text = urllib.request.urlopen(req, timeout=900).read()
            return json.loads(text) if text else {}
        except urllib.error.HTTPError as e:
            sys.exit(f"HTTP {e.code} {method} {url.split(PKG)[-1]}: {e.read()[:600].decode()}")

    edit = f"/edits/{call('POST', f'{API}/edits', {})['id']}"
    show = lambda: [(r.get("name"), r.get("versionCodes"), r["status"]) for r in call("GET", f"{API}{edit}/tracks/{track}").get("releases", [])]
    print("before:", track, show())
    with open(aab, "rb") as f:
        code = call("POST", f"{UPLOAD}{edit}/bundles?uploadType=media", raw=f.read())["versionCode"]
    release = {"name": name, "versionCodes": [str(code)], "status": status, "releaseNotes": [{"language": "en-US", "text": notes}]}
    call("PUT", f"{API}{edit}/tracks/{track}", {"track": track, "releases": [release]})
    print("after: ", track, show())
    call("POST", f"{API}{edit}:validate")
    print("VALID")
    if os.environ.get("VALIDATE"):
        call("DELETE", f"{API}{edit}")
        print("dry run: thrown away, nothing sent")
        return
    call("POST", f"{API}{edit}:commit")
    print(f"committed: version code {code} on {track} as {status}")


main()
