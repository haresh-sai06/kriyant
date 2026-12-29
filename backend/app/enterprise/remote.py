"""Short-lived single-instance dev relay. No logins, cookies or shell access on the phone."""
import asyncio
import secrets
from time import monotonic

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect

from app.enterprise.auth import require_permission

router = APIRouter(prefix="/v1/enterprise/remote")
tickets = {}
waiting = {}


@router.post("/ticket")
async def ticket(ctx=Depends(require_permission("twins:read"))):
    now = monotonic()
    for key, expiry in list(tickets.items()):
        if expiry <= now:
            tickets.pop(key)
    if len(tickets) >= 500:
        raise HTTPException(429, "Try pairing again shortly.")
    key = secrets.token_urlsafe(32)
    tickets[key] = now + 45
    return {"ticket": key}


async def relay(source, destination, limit):
    while True:
        message = await source.receive_text()
        if not message.strip() or len(message) > limit:
            return
        await destination.send_text(message)


@router.websocket("/ws")
async def remote(ws: WebSocket):
    if ws.headers.get("origin") != "https://kriyant-studio.vercel.app":
        await ws.close(code=1008)
        return
    await ws.accept()
    code = None
    tasks = []
    try:
        hello = await asyncio.wait_for(ws.receive_json(), 10)
        if not isinstance(hello, dict):
            return
        if "code" in hello:
            slot = waiting.pop(str(hello["code"]), None)
            if slot is None or slot.done():
                return
            done = asyncio.Event()
            slot.set_result((ws, done))
            await asyncio.wait_for(done.wait(), 1810)
            return
        if tickets.pop(str(hello.get("ticket")), 0) <= monotonic():
            return
        code = secrets.token_urlsafe(32)
        slot = waiting[code] = asyncio.get_running_loop().create_future()
        await ws.send_json({"code": code})
        # Watch the desktop during pairing so closing the panel invalidates the QR.
        watch = asyncio.create_task(ws.receive_text())
        tasks.append(watch)
        ready, _ = await asyncio.wait([watch, slot], timeout=120, return_when=asyncio.FIRST_COMPLETED)
        if slot not in ready:
            return
        phone, done = slot.result()
        try:
            watch.cancel()
            await asyncio.gather(watch, return_exceptions=True)
            await ws.send_json({"connected": True})
            await phone.send_json({"connected": True})
            tasks = [asyncio.create_task(relay(phone, ws, 2500)),
                     asyncio.create_task(relay(ws, phone, 12000))]
            await asyncio.wait(tasks, timeout=1800, return_when=asyncio.FIRST_COMPLETED)
        finally:
            done.set()
    except (WebSocketDisconnect, TimeoutError, ValueError, RuntimeError):
        pass
    finally:
        waiting.pop(code, None)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        try:
            await ws.close()
        except (RuntimeError, WebSocketDisconnect):
            pass
