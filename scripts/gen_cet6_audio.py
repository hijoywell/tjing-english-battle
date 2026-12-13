#!/usr/bin/env python3
"""
为「大学六级」词库增量生成音频（不覆盖已有 5622 条映射）

- Edge-TTS en-US-JennyNeural，与全量脚本同参数
- 压缩为 22.05kHz / 单声道 / 24kbps
- 按每包 400 词切分为 audio_cet6_0..N 分包
- 合并写入 utils/audio_map.js，并同步 app.json 的 subpackages 声明

用法：/tmp/edge_venv/bin/python scripts/gen_cet6_audio.py
"""
import asyncio, json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SUB_ROOT = os.path.join(BASE_DIR, "subpackages")
MAP_JS = os.path.join(BASE_DIR, "utils", "audio_map.js")
APP_JSON = os.path.join(BASE_DIR, "app.json")
TMP = "/tmp/eb_cet6_raw"
VOICE = "en-US-JennyNeural"
CHUNK = 400
PROXY = os.environ.get("EDGE_PROXY", "http://127.0.0.1:7890")
STAGE = "cet6"

try:
    import edge_tts
except ImportError:
    print("请先安装 edge-tts：/tmp/edge_venv/bin/pip install 'edge-tts>=7.4.2'")
    sys.exit(1)


def load_vocab():
    src = open(os.path.join(BASE_DIR, "utils", "vocab", f"{STAGE}.js"), encoding="utf-8").read()
    return json.loads(src.split("=", 1)[1].strip().rstrip(";"))


def load_map():
    src = open(MAP_JS, encoding="utf-8").read()
    return json.loads(src.split("=", 1)[1].strip().rstrip(";"))


async def synth(word, raw_path, sem):
    if os.path.exists(raw_path) and os.path.getsize(raw_path) > 512:
        return True
    async with sem:
        for attempt in range(4):
            try:
                await edge_tts.Communicate(word, VOICE, rate="-4%", proxy=PROXY).save(raw_path)
                if os.path.getsize(raw_path) > 512:
                    return True
            except Exception:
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
    vocab = load_vocab()
    audio_map = load_map()
    os.makedirs(TMP, exist_ok=True)

    jobs = []
    for i in range(0, len(vocab), CHUNK):
        pkg = f"audio_{STAGE}_{i // CHUNK}"
        for row in vocab[i:i + CHUNK]:
            w = row[0]
            audio_map[w] = pkg
            jobs.append((w, os.path.join(TMP, f"{w}.mp3"), os.path.join(SUB_ROOT, pkg, f"{w}.mp3")))

    todo = [j for j in jobs if not (os.path.exists(j[2]) and os.path.getsize(j[2]) > 512)]
    print(f"六级词 {len(vocab)} 个，待生成 {len(todo)} 个，开始合成（并发 12）…", flush=True)

    sem = asyncio.Semaphore(12)
    ok = done = 0
    for coro in asyncio.as_completed([synth(w, raw, sem) for w, raw, _ in todo]):
        if await coro:
            ok += 1
        done += 1
        if done % 150 == 0:
            print(f"  合成 {done}/{len(todo)}（成功 {ok}）", flush=True)

    print("压缩并写入分包…", flush=True)
    pairs = [(raw, dst) for _, raw, dst in jobs if os.path.exists(raw)]
    total = 0
    with ThreadPoolExecutor(max_workers=8) as ex:
        for sz in ex.map(compress, pairs):
            total += sz

    # 合并写回映射表（按字母排序，便于 diff）
    ordered = {k: audio_map[k] for k in sorted(audio_map)}
    with open(MAP_JS, "w", encoding="utf-8") as f:
        f.write("module.exports=" + json.dumps(ordered, ensure_ascii=False, separators=(",", ":")) + ";\n")

    # 同步 app.json 分包声明
    app = json.load(open(APP_JSON, encoding="utf-8"))
    have = {s["name"] for s in app["subpackages"]}
    added = []
    for i in range(0, len(vocab), CHUNK):
        name = f"audio_{STAGE}_{i // CHUNK}"
        if name in have:
            continue
        app["subpackages"].append({"name": name, "root": f"subpackages/{name}/", "pages": []})
        added.append(name)
    if added:
        json.dump(app, open(APP_JSON, "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    print(f"✅ 完成：{len(pairs)} 个音频，{total/1024/1024:.2f} MB；映射 {len(ordered)} 条；新增分包 {len(added)} 个", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
