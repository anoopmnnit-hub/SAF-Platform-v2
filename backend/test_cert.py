import urllib.request
import urllib.parse
import json
import time


def upload_file(url, file_path):
    import mimetypes

    boundary = "----WebKitFormBoundary7MA4YWxkTrZu0gW"
    with open(file_path, "rb") as f:
        file_data = f.read()

    body = (
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{file_path.split("/")[-1]}"\r\n'
            f"Content-Type: application/pdf\r\n\r\n"
        ).encode("utf-8")
        + file_data
        + f"\r\n--{boundary}--\r\n".encode("utf-8")
    )

    req = urllib.request.Request(url, data=body)
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    with urllib.request.urlopen(req) as response:
        return json.loads(response.read().decode("utf-8"))


url = "http://localhost:8000/api/v1/certificates/upload"

# Upload C1
res1 = upload_file(url, "sample_pdf/Annex_C1_ISCC_EU_Biofuels_PoS (1).pdf")
log_id_1 = res1["log_id"]

# Upload C3
res2 = upload_file(url, "sample_pdf/Annex_C3_ISCC_PLUS_SD.pdf")
log_id_2 = res2["log_id"]

print(f"Uploaded successfully! Log IDs: {log_id_1}, {log_id_2}")
time.sleep(3)


def get_json(url):
    with urllib.request.urlopen(url) as response:
        return json.loads(response.read().decode("utf-8"))


def wait_for_completion(log_id):
    endpoint = f"http://localhost:8000/api/v1/certificates/upload-logs/{log_id}"
    while True:
        status = get_json(endpoint)
        if status and status.get("status") in ["COMPLETED", "FAILED"]:
            return status
        time.sleep(2)


print("Waiting for C1 processing...")
status1 = wait_for_completion(log_id_1)
print("Waiting for C3 processing...")
status2 = wait_for_completion(log_id_2)


print("\n--- C1 RESULT ---")
if status1 and status1.get("details", {}).get("successful"):
    print(json.dumps(status1["details"]["successful"][0]["extracted_data"], indent=2))
else:
    print(
        "C1 Failed:",
        json.dumps(status1.get("details") if status1 else "No response", indent=2),
    )

print("\n--- C3 RESULT ---")
if status2 and status2.get("details", {}).get("successful"):
    print(json.dumps(status2["details"]["successful"][0]["extracted_data"], indent=2))
else:
    print(
        "C3 Failed:",
        json.dumps(status2.get("details") if status2 else "No response", indent=2),
    )
