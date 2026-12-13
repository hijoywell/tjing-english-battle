#!/usr/bin/env python3
"""
批量使用 Microsoft Edge-TTS (en-US-JennyNeural) 生成高质量真人感美音 MP3
用法：/tmp/edge_venv/bin/python scripts/gen_edge_audio.py --stage primary
"""
import argparse, asyncio, json, os
import edge_tts

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO_DIR = os.path.join(BASE_DIR, "assets", "audio")
VOCAB_JSON = os.path.join(BASE_DIR, "assets", "vocab_all.json")
VOICE = "en-US-JennyNeural"

async def synth_many(words, force=False, concurrency=12):
    os.makedirs(AUDIO_DIR, exist_ok=True)
    sem = asyncio.Semaphore(concurrency)
    ok = 0

    async def one(w):
        nonlocal ok
        dst = os.path.join(AUDIO_DIR, f"{w}.mp3")
        if not force and os.path.exists(dst) and os.path.getsize(dst) > 512:
            ok += 1
            return
        async with sem:
            try:
                tmp = dst + ".tmp"
                comm = edge_tts.Communicate(w, VOICE, rate="-4%")
                await comm.save(tmp)
                os.replace(tmp, dst)
                ok += 1
            except Exception as e:
                print(f"fail {w}: {e}")

    await asyncio.gather(*(one(w) for w in words))
    print(f"Done! {ok}/{len(words)} words ready in {AUDIO_DIR} using {VOICE}")

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--stage", choices=["existing", "primary", "junior", "senior", "cet4", "all"], default="existing")
    p.add_argument("--force", action="store_true")
    args = p.parse_args()

    if args.stage == "existing":
        words = sorted([f[:-4] for f in os.listdir(AUDIO_DIR) if f.endswith(".mp3")])
    else:
        data = json.load(open(VOCAB_JSON, encoding="utf-8"))
        if args.stage == "all":
            words = sorted({r[0] for rows in data.values() for r in rows})
        else:
            words = [r[0] for r in data[args.stage]]

    asyncio.run(synth_many(words, force=args.force))

if __name__ == "__main__":
    main()
