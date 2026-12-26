#!/usr/bin/env python3
"""Claim queued VisionCraft web jobs and run them on the local GPU bridge."""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from typing import Any, Dict, Optional

PLATFORM_URL = os.environ.get("VISIONCRAFT_PLATFORM_URL", "http://127.0.0.1:3060").rstrip("/")
BRIDGE_URL = os.environ.get("VISIONCRAFT_BRIDGE_URL", "http://127.0.0.1:7591").rstrip("/")
POLL_SECONDS = int(os.environ.get("VISIONCRAFT_WORKER_POLL", "8"))


def request_json(url: str, payload: Optional[Dict[str, Any]] = None, method: Optional[str] = None) -> Dict[str, Any]:
    data = None
    headers = {"Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method or ("POST" if data else "GET"))
    with urllib.request.urlopen(req, timeout=120) as response:
        return json.loads(response.read().decode("utf-8"))


def bridge_health() -> Dict[str, Any]:
    try:
        return request_json(f"{BRIDGE_URL}/health")
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        return {"ok": False, "device": "", "message": "本地桥接服务未启动。"}


def heartbeat(bridge: Dict[str, Any]) -> None:
    request_json(
        f"{PLATFORM_URL}/worker/heartbeat",
        {
            "device": bridge.get("device") or "",
            "bridgeReady": bool(bridge.get("ok")),
            "message": "处理节点在线。" if bridge.get("ok") else "节点在线，但还没有连上 VisionCraft 桥接。",
        },
    )


def claimed_upload(job: Dict[str, Any], uploads: list[Dict[str, Any]], item: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    claimed_id = (item or {}).get("uploadId") or job.get("uploadId")
    if claimed_id:
        matched = next((entry for entry in uploads if entry.get("id") == claimed_id), None)
        if matched:
            return matched
    return uploads[0] if uploads and not item else None


def completion_body(job: Dict[str, Any], item: Optional[Dict[str, Any]], status: str, **fields: Any) -> Dict[str, Any]:
    body: Dict[str, Any] = {"status": status, **fields}
    if item and item.get("uploadId"):
        body["uploadId"] = item["uploadId"]
    return body


def process_job(job: Dict[str, Any], uploads: list[Dict[str, Any]], item: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    upload = claimed_upload(job, uploads, item)
    if not upload or not upload.get("dataUrl"):
        raise RuntimeError("任务没有可用图片。")
    payload = request_json(
        f"{BRIDGE_URL}/process",
        {
            "image": upload["dataUrl"],
            "taskType": "inpainting",
            "targetPrompt": job.get("targetPrompt") or "前景主体",
            "backgroundPrompt": "干净自然背景，保留主体，边缘清晰",
            "inpaintMode": "background",
            "sourceName": upload.get("filename") or "upload",
        },
    )
    if not payload.get("resultImage"):
        raise RuntimeError("桥接没有返回结果图。")
    return {
        "id": f"result_{job['id']}",
        "beforeUrl": upload["dataUrl"],
        "afterUrl": payload["resultImage"],
        "maskUrl": payload.get("maskImage"),
        "statusText": payload.get("status") or "",
        "selectedStyleId": job.get("styleId"),
        "selectedPresetId": job.get("presetId"),
        "styleLabel": "真实本机处理",
    }


def main() -> None:
    print(f"VisionCraft local worker -> {PLATFORM_URL}")
    print(f"Bridge -> {BRIDGE_URL}")
    while True:
        try:
            bridge = bridge_health()
            heartbeat(bridge)
            claimed = request_json(f"{PLATFORM_URL}/worker/jobs/claim", {}, method="POST")
            job = claimed.get("job")
            item = claimed.get("item")
            if job:
                print(f"claimed {job['id']}")
                if not bridge.get("ok"):
                    request_json(
                        f"{PLATFORM_URL}/worker/jobs/{job['id']}/complete",
                        completion_body(
                            job,
                            item,
                            "failed",
                            error="处理节点在线，但本机 VisionCraft 桥接未启动。",
                        ),
                    )
                else:
                    try:
                        result = process_job(job, claimed.get("uploads") or [], item)
                        request_json(
                            f"{PLATFORM_URL}/worker/jobs/{job['id']}/complete",
                            completion_body(job, item, "ready", result=result),
                        )
                        print(f"completed {job['id']}")
                    except Exception as exc:  # noqa: BLE001
                        request_json(
                            f"{PLATFORM_URL}/worker/jobs/{job['id']}/complete",
                            completion_body(job, item, "failed", error=str(exc)),
                        )
                        print(f"failed {job['id']}: {exc}")
        except Exception as exc:  # noqa: BLE001
            print(f"worker loop error: {exc}")
        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()
