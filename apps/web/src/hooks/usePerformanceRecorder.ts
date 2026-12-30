import {useEffect,useRef,useState} from "react";
import {pcm16Header} from "../lib/wav";
type Tap={context:AudioContext;source:AudioNode};
type Session={tap:Tap;node:AudioWorkletNode;chunks:ArrayBuffer[];frames:number;timer?:number};
const registered=new WeakMap<AudioContext,Promise<void>>();
export function usePerformanceRecorder(getTap:()=>Tap|null) {
  const session=useRef<Session|null>(null),busy=useRef(false),generation=useRef(0),urlRef=useRef<string|null>(null);
  const [status,setStatus]=useState<"idle"|"starting"|"recording"|"stopping"|"ready"|"error">("idle");
  const [seconds,setSeconds]=useState(0),[url,setUrl]=useState<string|null>(null),[error,setError]=useState("");
  function release(s:Session) {
    if(s.timer!==undefined)window.clearTimeout(s.timer);
    try{s.tap.source.disconnect(s.node);}catch{}
    try{s.node.disconnect();s.node.port.close();}catch{}
    if(session.current===s)session.current=null;
  }
  function finalize(s:Session) {
    if(session.current!==s)return;
    release(s);busy.current=false;
    if(!s.frames){setError("No audio frames captured.");setStatus("error");return;}
    const data=new Blob([pcm16Header(s.frames,s.tap.context.sampleRate,2),...s.chunks],{type:"audio/wav"});
    if(urlRef.current)URL.revokeObjectURL(urlRef.current);
    urlRef.current=URL.createObjectURL(data);setUrl(urlRef.current);
    setSeconds(s.frames/s.tap.context.sampleRate);setStatus("ready");
  }
  async function start() {
    if(busy.current)return;
    const tap=getTap();
    if(!tap||!tap.context.audioWorklet||typeof AudioWorkletNode==="undefined") {
      setError("Recording requires an unlocked instrument and AudioWorklet support.");setStatus("error");return;
    }
    busy.current=true;const id=++generation.current;
    setStatus("starting");setError("");setSeconds(0);
    try{
      let load=registered.get(tap.context);
      if(!load){load=tap.context.audioWorklet.addModule("/recorder-worklet.js");registered.set(tap.context,load);}
      await load;
      if(id!==generation.current)return;
      if(tap.context.state!=="running")throw new Error("Audio is suspended");
      const node=new AudioWorkletNode(tap.context,"technopeace-recorder",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:"explicit",processorOptions:{maxFrames:Math.floor(tap.context.sampleRate*180)}});
      const s:Session={tap,node,chunks:[],frames:0};
      session.current=s;
      node.port.onmessage=e=>{
        if(session.current!==s)return;
        const msg=e.data;
        if(msg.kind==="pcm"&&msg.pcm instanceof ArrayBuffer&&msg.pcm.byteLength%4===0){
          const count=msg.pcm.byteLength/4;
          if(s.frames+count>tap.context.sampleRate*180){release(s);busy.current=false;setError("Recording limit exceeded.");setStatus("error");return;}
          s.chunks.push(msg.pcm);s.frames+=count;setSeconds(s.frames/tap.context.sampleRate);
        } else if(msg.kind==="done")finalize(s);
      };
      node.onprocessorerror=()=>{if(session.current===s){release(s);busy.current=false;setError("Recording processor stopped unexpectedly.");setStatus("error");}};
      tap.source.connect(node);node.connect(tap.context.destination);
      setStatus("recording");
    }catch{
      if(id!==generation.current)return;
      registered.delete(tap.context);
      if(session.current)release(session.current);
      busy.current=false;setError("Unable to start local recording. Try again after unlocking audio.");setStatus("error");
    }
  }
  function stop() {
    const s=session.current;if(!s||s.timer!==undefined)return;
    setStatus("stopping");s.node.port.postMessage("stop");
    s.timer=window.setTimeout(()=>finalize(s),1500);
  }
  useEffect(()=>()=>{generation.current++;busy.current=false;if(session.current)release(session.current);if(urlRef.current)URL.revokeObjectURL(urlRef.current);},[]);
  return {status,seconds,url,error,start,stop};
}
