#!/usr/bin/env python3
"""
《英语大作战》微信小程序 —— 全量 5,601 词离线美音一键生成 + 自动分包脚本
- 使用 Microsoft Edge-TTS (en-US-JennyNeural) 真人感美音
- 自动压缩为 22.05kHz / 单声道 / 24kbps（每词约 2.6KB，全库约 15MB）
- 按「学段 + 每包 400 词」自动切分为多个微信分包（单个分包 < 2MB，总计 < 20MB）
- 同时生成 utils/audio_map.js（单词 -> 分包名），供 utils/audio.js 按需加载

用法：/tmp/edge_venv/bin/python scripts/gen_all_audio.py
"""
import asyncio, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VOCAB = os.path.join(BASE_DIR, "assets", "vocab_all.json")
SUB_ROOT = os.path.join(BASE_DIR, "subpackages")
MAP_JS = os.path.join(BASE_DIR, "utils", "audio_map.js")
TMP = "/tmp/eb_audio_raw"
VOICE = "en-US-JennyNeural"
CHUNK = 400
PROXY = os.environ.get("EDGE_PROXY", "http://127.0.0.1:7890")

try:
    import edge_tts
except ImportError:
    print("请先安装 edge-tts：pip install edge-tts>=7.4.2")
    sys.exit(1)

async def synth(word, raw_path, sem):
    if os.path.exists(raw_path) and os.path.getsize(raw_path) > 512:
        return True
    async with sem:
        for attempt in range(4):
            try:
                await edge_tts.Communicate(word, VOICE, rate="-4%", proxy=PROXY).save(raw_path)
                if os.path.getsize(raw_path) > 512:
                    return True
            except Exception as e:
                await asyncio.sleep(1.5 * (attempt + 1))
        return False

def compress(args):
    src, dst = args
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error", "-i", src,
        "-af", "highpass=f=80,lowpass=f=7000,silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_threshold=-45dB:stop_duration=0.06",
        "-ar", "22050", "-ac", "1", "-b:a", "24k", dst
    ], check=False)
    return os.path.getsize(dst) if os.path.exists(dst) else 0

async def main():
    data = json.load(open(VOCAB, encoding="utf-8"))
    os.makedirs(TMP, exist_ok=True)
    sem = asyncio.Semaphore(12)

    audio_map = {}
    jobs = []
    for stage in ["primary", "junior", "senior", "cet4"]:
        words = [r[0] for r in data.get(stage, [])]
        for i in range(0, len(words), CHUNK):
            pkg = f"audio_{stage}_{i // CHUNK}"
            for w in words[i:i + CHUNK]:
                audio_map[w] = pkg
                raw = os.path.join(TMP, f"{w}.mp3")
                jobs.append((w, raw, os.path.join(SUB_ROOT, pkg, f"{w}.mp3")))

    print(f"共 {len(jobs)} 个单词，开始 Edge-TTS 合成（并发 12，自动重试，代理 {PROXY}）…", flush=True)
    ok = 0
    done = 0
    for coro in asyncio.as_completed([synth(w, raw, sem) for w, raw, _ in jobs]):
        if await coro:
            ok += 1
        done += 1
        if done % 200 == 0:
            print(f"  合成进度 {done}/{len(jobs)}（成功 {ok}）", flush=True)

    print("开始 ffmpeg 压缩并写入分包…", flush=True)
    pairs = [(raw, dst) for _, raw, dst in jobs if os.path.exists(raw)]
    total = 0
    with ThreadPoolExecutor(max_workers=8) as ex:
        for sz in ex.map(compress, pairs):
            total += sz

    with open(MAP_JS, "w", encoding="utf-8") as f:
        f.write("module.exports=" + json.dumps(audio_map, ensure_ascii=False, separators=(",", ":")) + ";\n")

    print(f"✅ 完成：{len(pairs)} 个音频，总体积 {total/1024/1024:.2f} MB；映射表 {os.path.getsize(MAP_JS)/1024:.1f} KB -> {MAP_JS}")

if __name__ == "__main__":
    asyncio.run(main())
