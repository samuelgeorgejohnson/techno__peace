// Air passing uneven surfaces. Slow turbulent body, shifting resonance,
// and a brief rustle on the leading edge. No direct broadband feed.
export function renderWind(out: Float32Array, rate: number) {
  let elapsed = 0;
  while (elapsed < out.length / rate) {
    const length = 1.9 + Math.random()*4.8;
    const onset = Math.floor(elapsed*rate);
    const center = 135 + Math.random()*160;
    const strength = 0.55 + 0.4*Math.random();
    let slow=0, body=0, floor=0, band=0, low=0, leaf=0, leafLow=0;
    for (let i=0; i<length*rate && onset+i<out.length; i++) {
      const t=i/rate, x=t/length;
      const rise=Math.sin(Math.PI*Math.pow(x,0.74))**2;
      const swirl=rise*(0.86+0.14*Math.sin(7*t+2*x));
      const white=2*Math.random()-1;
      slow+=0.065*(white-slow);
      body+=0.052*(slow-body);
      floor+=0.011*(body-floor);
      const f=2*Math.sin(Math.PI*(center+185*swirl+24*Math.sin(4*t))/rate);
      low+=f*band;
      band+=f*(slow-low-0.42*band);
      leafLow+=0.39*leaf;
      leaf+=0.39*(slow-leafLow-0.73*leaf);
      const rustle=Math.exp(-120*(x-0.26)**2)*(0.5+0.5*Math.sin(39*t));
      const value=0.83*(body-floor)+0.62*band+0.25*rustle*leaf;
      out[onset+i]=Math.min(1,(out.length-onset-i)/rate)*strength*swirl*value;
    }
    elapsed+=length+0.1+Math.random()*1.3;
  }
}

export function windLevel(speed:number, gust:number, seconds:number) {
  const swell=Math.max(0,0.55*Math.sin(1.3*seconds)+0.45*Math.sin(0.71*seconds+0.4));
  return 0.44*Math.sqrt(Math.min(1,Math.max(0,speed)))*(1+0.7*gust*swell*swell);
}
