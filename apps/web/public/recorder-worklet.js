// Captures the instrument's post-master signal, never a microphone.
// Silence at the output prevents a duplicate path to the speakers.
class TechnoPeaceRecorder extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.limit = Math.max(1, Math.min(sampleRate * 180, Math.floor(options.processorOptions?.maxFrames || sampleRate * 180)));
    this.frames = 0; this.used = 0; this.stopped = false;
    this.buffer = new ArrayBuffer(4096 * 4); this.view = new DataView(this.buffer);
    this.port.onmessage = e => { if (e.data === "stop") this.finish(); };
  }
  flush() {
    if (!this.used) return;
    const pcm = this.buffer.slice(0, this.used * 4);
    this.port.postMessage({kind:"pcm",pcm,frames:this.frames},[pcm]);
    this.used=0;
  }
  finish() {
    if(this.stopped)return;
    this.stopped=true;this.flush();
    this.port.postMessage({kind:"done",frames:this.frames});
  }
  process(inputs,outputs) {
    for(const channel of outputs[0]||[])channel.fill(0);
    if(this.stopped)return false;
    const left=inputs[0]?.[0],right=inputs[0]?.[1]||left;
    if(!left)return true;
    const quantize=x=>Math.round(Math.min(1,Math.max(-1,Number.isFinite(x)?x:0))*(x<0?32768:32767));
    for(let i=0;i<left.length&&this.frames<this.limit;i++){
      this.view.setInt16(this.used*4,quantize(left[i]),true);
      this.view.setInt16(this.used*4+2,quantize(right[i]),true);
      this.used++;this.frames++;
      if(this.used===4096)this.flush();
    }
    if(this.frames>=this.limit){this.finish();return false;}
    return true;
  }
}
registerProcessor("technopeace-recorder",TechnoPeaceRecorder);
