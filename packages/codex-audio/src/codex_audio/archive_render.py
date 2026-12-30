"""Bounded, deterministic local archive prototype; accepts supplied source data,
never invents historical observations or calls providers. Six equal civil-day
windows, streamed into a single mono PCM16 WAV with duration-preserving overlap."""
from __future__ import annotations
import argparse
from datetime import date
import hashlib
import json
import math
from pathlib import Path
import tempfile
import numpy as np
import soundfile as sf
from .archive_plan import plan_windows, manifest_key
from .render_block import render_block

VERSION = "archive-render-v1"
PEAK = 10 ** (-1/20)

def digest(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def render_archive(source: Path, out: Path, seconds: int = 60, sample_rate: int = 24000) -> dict:
    if not 1<=seconds<=60 or not 8000<=sample_rate<=48000:
        raise ValueError("Local prototype: 1-60 seconds per window, 8-48 kHz")
    raw=source.read_bytes()
    if len(raw)>1_000_000: raise ValueError("Manifest exceeds size limit")
    data=json.loads(raw)
    provider=data.get("provider")
    if not isinstance(provider,str) or not provider.strip(): raise ValueError("Explicit source provider required")
    if data.get("basis") not in ("modelled","reported","observed","fixture"):
        raise ValueError("Explicit source basis required")
    windows=plan_windows(date.fromisoformat(data["day"]),data["timezone"],playback_seconds=seconds)
    signals=data.get("windows")
    if not isinstance(signals,list) or len(signals)!=len(windows):
        raise ValueError("Exactly six supplied source windows required")
    for w,s in zip(windows,signals):
        if s.get("starts_at_utc")!=w.starts_at_utc or s.get("ends_at_utc")!=w.ends_at_utc:
            raise ValueError("Source window mismatch")
        for name,lo,hi in [("cloudCover",0,1),("windMps",0,200),("sunAltitudeDeg",-90,90),("moonPhase",0,1)]:
            v=s.get(name)
            if isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or not lo<=v<=hi:
                raise ValueError("Missing or invalid "+name)
    checksum=hashlib.sha256(raw).hexdigest()
    base_key=manifest_key(data["place_id"],windows,checksum,VERSION)
    key=hashlib.sha256(f"{base_key}:{sample_rate}".encode()).hexdigest()
    out.mkdir(parents=True,exist_ok=True)
    audio=out/(key+".wav");manifest=out/(key+".json")
    if audio.exists() and manifest.exists():
        try:
            previous=json.loads(manifest.read_text())
            if previous["key"]==key and previous["audio_sha256"]==digest(audio):return previous
        except (ValueError,KeyError,OSError): pass
    frames=seconds*sample_rate
    overlap=min(sample_rate//4,frames//4)
    fade=np.linspace(0,1,overlap,dtype=np.float32)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        scratch=Path(tmp)/"render.wav"; mpath=Path(tmp)/"manifest.json"
        tail=None
        with sf.SoundFile(scratch,"w",samplerate=sample_rate,channels=1,subtype="PCM_16") as writer:
            for i,sig in enumerate(signals):
                rng=np.random.default_rng(int(key[:16],16)+i)
                count=frames+(overlap if i<len(signals)-1 else 0)
                block=render_block(sig,np.nextafter(count/sample_rate,float("inf")),sample_rate,rng=rng)
                if len(block)!=count or not np.all(np.isfinite(block)):raise ValueError("Invalid DSP output")
                block*=min(1.0,PEAK/(float(np.max(np.abs(block))) or 1.0))
                if i==len(signals)-1: block[frames-overlap:frames]*=fade[::-1]
                if tail is not None:
                    writer.write(tail*(1-fade)+block[:overlap]*fade)
                    writer.write(block[overlap:frames])
                else:
                    block[:overlap]*=fade
                    writer.write(block[:frames])
                tail=block[frames:].copy()
        check=sf.info(scratch)
        if check.frames!=frames*len(windows):raise ValueError("Archive duration mismatch")
        result={"key":key,"version":VERSION,"provider":provider,"basis":data["basis"],"source_sha256":checksum,
                "audio":audio.name,"audio_sha256":digest(scratch),"sample_rate":sample_rate,"channels":1,
                "duration_seconds":seconds*len(windows),"overlap_seconds":overlap/sample_rate,"windows":[w.__dict__ for w in windows]}
        mpath.write_text(json.dumps(result,indent=2))
        scratch.replace(audio);mpath.replace(manifest)
        return result

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("source",type=Path);p.add_argument("out",type=Path)
    p.add_argument("--seconds",type=int,default=60);p.add_argument("--sample-rate",type=int,default=24000)
    args=p.parse_args();print(json.dumps(render_archive(args.source,args.out,args.seconds,args.sample_rate),indent=2))
if __name__=="__main__":main()
