/** PCM16 WAV header. Audio bytes arrive as bounded interleaved little-endian PCM chunks. */
export function pcm16Header(frames:number,rate:number,channels:1|2) {
  if(!Number.isSafeInteger(frames)||frames<0||!Number.isInteger(rate)||rate<8000||rate>192000||![1,2].includes(channels))
    throw new Error("Invalid PCM format");
  const bytes=frames*channels*2;
  if(bytes>0xffffffff-36)throw new Error("Recording too large for WAV");
  const buffer=new ArrayBuffer(44),v=new DataView(buffer);
  const str=(at:number,text:string)=>{for(let i=0;i<text.length;i++)v.setUint8(at+i,text.charCodeAt(i));};
  str(0,"RIFF");v.setUint32(4,36+bytes,true);str(8,"WAVE");str(12,"fmt ");
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,rate,true);
  v.setUint32(28,rate*channels*2,true);v.setUint16(32,channels*2,true);v.setUint16(34,16,true);
  str(36,"data");v.setUint32(40,bytes,true);return buffer;
}
