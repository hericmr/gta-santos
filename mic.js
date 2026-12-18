// Voz mono, blocos de 20 ms a 16 kHz. A taxa de entrada depende do dispositivo.
class Voz extends AudioWorkletProcessor {
 constructor(){
  super()
  this.samples=new Int16Array(320)
  this.i=this.frac=this.sum=this.n=0
 }
 process(inputs){
  const audio=inputs[0][0]
  if(!audio)return true
  for(const v of audio){
   this.sum+=v;this.n++;this.frac+=16000
   if(this.frac>=sampleRate){
    this.frac-=sampleRate
    this.samples[this.i++]=Math.max(-1,Math.min(1,this.sum/this.n))*32767
    this.sum=this.n=0
    if(this.i===320){this.port.postMessage(this.samples.buffer);this.i=0}
   }
  }
  return true
 }
}
registerProcessor('voz',Voz)
