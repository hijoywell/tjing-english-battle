#!/usr/bin/env python3
"""
《英语大作战》本地真机预览服务（带按需 Edge-TTS 神经拟人美音自动合成与永久缓存）
全库 5,601 词：已有 MP3 秒返回，未生成的新词自动 0.3s 实时调用 en-US-JennyNeural 合成并缓存到 assets/audio/！
"""
import asyncio, http.server, os, re, socketserver, threading

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO_DIR = os.path.join(BASE_DIR, "assets", "audio")
VOICE = "en-US-JennyNeural"
PROXY = os.environ.get("EDGE_PROXY", "http://127.0.0.1:7890")
os.makedirs(AUDIO_DIR, exist_ok=True)

import edge_tts

gen_locks = {}
locks_guard = threading.Lock()

def ensure_word_mp3(word: str) -> str:
    clean = word.lower().strip()
    if not re.fullmatch(r"[a-z]{1,24}", clean):
        return ""
    target = os.path.join(AUDIO_DIR, f"{clean}.mp3")
    if os.path.exists(target) and os.path.getsize(target) > 512:
        return target

    with locks_guard:
        lock = gen_locks.setdefault(clean, threading.Lock())

    with lock:
        if os.path.exists(target) and os.path.getsize(target) > 512:
            return target
        tmp = target + ".tmp"
        try:
            async def _synth():
                comm = edge_tts.Communicate(clean, VOICE, rate="-4%", proxy=PROXY)
                await comm.save(tmp)
            asyncio.run(_synth())
            if os.path.exists(tmp) and os.path.getsize(tmp) > 512:
                os.replace(tmp, target)
                print(f"🎙️ Edge-TTS ({VOICE}) synthesized & cached: {clean}.mp3 ({os.path.getsize(target)} B)", flush=True)
                return target
        except Exception as e:
            print(f"⚠️ Edge-TTS failed for {clean}: {e}", flush=True)
            if os.path.exists(tmp):
                os.remove(tmp)
    return ""

class SmartMiniProgramHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def _maybe_synth(self):
        m = re.match(r"^/assets/audio/([a-zA-Z]+)\.mp3(?:\?.*)?$", self.path)
        if m:
            ensure_word_mp3(m.group(1))

    def do_HEAD(self):
        self._maybe_synth()
        return super().do_HEAD()

    def do_GET(self):
        self._maybe_synth()
        return super().do_GET()

    def end_headers(self):
        if self.path.startswith("/assets/audio/"):
            self.send_header("Cache-Control", "public, max-age=86400")
        super().end_headers()

class ThreadedTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True

if __name__ == "__main__":
    port = 8080
    with ThreadedTCPServer(("0.0.0.0", port), SmartMiniProgramHandler) as httpd:
        print(f"🚀 English Battle Mini-Program Server with Edge-TTS ({VOICE}) live on http://0.0.0.0:{port}", flush=True)
        httpd.serve_forever()
