'use strict'
const el=id=>document.getElementById(id)
const canvas=el('jogo'),ctx=el('hud').getContext('2d')
let ws,audio,motor,volume,voz,stream,fonte,worklet,ouvindo=true,carregando=false,versao=0
const fila=new Map(), pressionadas=new Set()
function enviar(msg){if(ws?.readyState===1)ws.send(msg)}
let relogio
const medirDesempenho=new URLSearchParams(location.search).has('desempenho')
// Ajusta só a cena 3D. HUD, toque e física mantêm suas coordenadas.
// Aberto pelo editor de mapa: ?testar=x,y começa ali, com os ajustes guardados neste navegador.
const testeMapa=/^(-?[0-9.]+),(-?[0-9.]+)$/.exec(new URLSearchParams(location.search).get('testar')||'')
// ?monumento=nome&versao=n, junto com testar, mostra a barra que troca as versões sem sair do lugar.
const testeMonumento=testeMapa?new URLSearchParams(location.search).get('monumento')||'':''
let versaoVista=Number(new URLSearchParams(location.search).get('versao'))||1
const resolucaoFixa=new URLSearchParams(location.search).has('resolucaoFixa')
let escala3D=1,inicioMedicao=0,quadrosMedidos=0,lentas=0,rapidas=0,teto=1,subiuEm=-1e9,leve=false,mornas=0,fpsAntes=0,alivioInutil=false
// Suavização das bordas: 0, 2 ou 4 amostras.
let bordas=2
try{const v=localStorage.getItem('grb-bordas');if(['0','2','4'].includes(v))bordas=+v}catch{}
// Perfis gráficos, iguais aos de mecanica/qualidade.h. O ajuste automático só mexe na resolução.
const perfis=[{nome:'Econômico',fps:30,escala:.7},{nome:'Equilibrado',fps:60,escala:.85},{nome:'Alto',fps:60,escala:1}]
let perfil=2,automatico=true
let vidaCidade=true,chuvaCidade=true
try{vidaCidade=localStorage.getItem('grb-vida')!=='0';chuvaCidade=localStorage.getItem('grb-chuva')!=='0'}catch{}
try{const v=localStorage.getItem('grb-perfil');if(['0','1','2'].includes(v))perfil=+v;automatico=localStorage.getItem('grb-automatico')!=='0'}catch{}
const tempos=[]
function medirQuadro(tempo,intervalo){
 if(document.hidden||intervalo>500||!inicioMedicao){
  inicioMedicao=tempo;quadrosMedidos=lentas=rapidas=tempos.length=0
  return
 }
 if(medirDesempenho)tempos.push(intervalo)
 quadrosMedidos++
 if(tempo-inicioMedicao<1000)return
 const fps=1000*quadrosMedidos/(tempo-inicioMedicao)
 if(medirDesempenho){
  tempos.sort((a,b)=>a-b)
  const p95=tempos[Math.ceil(tempos.length*.95)-1]
  console.info('Santos3D',fps.toFixed(1),'FPS',p95.toFixed(1),'ms p95',
   canvas.width+'×'+canvas.height,jogo._triangulosQuadro(),'triângulos no quadro',
   jogo.HEAPU8.byteLength/1048576,'MiB de memória linear WASM')
  tempos.length=0
 }
 inicioMedicao=tempo;quadrosMedidos=0
 if(resolucaoFixa||!automatico||pausado||emMapa){lentas=rapidas=mornas=0;return}
 // Os limites valem para 60. No perfil de 30 quadros, 30 já é o ritmo cheio.
 const ritmo=fps*60/perfis[perfil].fps
 lentas=ritmo<40?lentas+1:0
 rapidas=ritmo>55?rapidas+1:0
 mornas=ritmo>=40&&ritmo<54?mornas+1:0
 if(lentas>=2){
  // Se subir a resolução foi o que deixou lento, não tenta de novo por um minuto.
  if(tempo-subiuEm<9000)teto=Math.max(.5,escala3D-.1)
  if(escala3D>.5)escala3D=Math.max(.5,escala3D-(ritmo<22?.25:.1))
  else if(!leve){leve=true;jogo._economizar(1)}
  lentas=rapidas=0
 }else if(mornas>=3&&!alivioInutil){
  // Um pouco abaixo de 60: tira só um pouco da resolução, até 80%.
  if(escala3D>.81){
   fpsAntes||=fps
   if(tempo-subiuEm<9000)teto=Math.max(.8,escala3D-.1)
   escala3D=Math.max(.8,escala3D-.1)
  }else if(fpsAntes&&fps<fpsAntes+2){alivioInutil=true;escala3D=teto=1;fpsAntes=0} // O limite é outro, como uma tela de 50 Hz.
  mornas=0
 }else if(rapidas>=5){
  fpsAntes=0
  if(tempo-subiuEm>60000)teto=1
  if(escala3D<teto){escala3D=Math.min(teto,escala3D+.1);subiuEm=tempo}
  lentas=rapidas=0
 }
}
// Sem aceleração gráfica o navegador desenha tudo pelo processador.
function semPlacaDeVideo(){
 const gl=document.createElement('canvas').getContext('webgl2')
 if(!gl)return false
 const info=gl.getExtension('WEBGL_debug_renderer_info')
 const nome=String(gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER))
 gl.getExtension('WEBGL_lose_context')?.loseContext()
 if(medirDesempenho)console.info('Santos3D vídeo:',nome)
 return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(nome)
}
function aviso(texto){
 el('aviso').textContent=texto
 clearTimeout(relogio)
 relogio=setTimeout(()=>el('aviso').textContent='',4300)
}
function desligar(){
 versao++
 if(stream&&rede)rede.microfone(null)
 stream?.getTracks().forEach(t=>t.stop())
 fonte?.disconnect();voz?.disconnect()
 if(voz)voz.port.onmessage=null
 stream=fonte=voz=null
 el('voz').textContent='Ativar voz';el('voz').classList.remove('ativo')
 el('voz').disabled=false
 atualizarFaixa(null)
 enviar('mic 0')
}
el('voz').onclick=async()=>{
 if(stream)return desligar()
 if(!window.isSecureContext||!navigator.mediaDevices||!audio||(!rede&&!audio.audioWorklet))
  return aviso('Use HTTPS ou localhost para ativar o microfone.')
 const pedido=++versao
 el('voz').disabled=true
 try{
  await audio.resume()
  if(!rede)worklet??=audio.audioWorklet.addModule('mic.js')
  await worklet
  if(pedido!==versao)return
  const mic=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
  if(pedido!==versao){mic.getTracks().forEach(t=>t.stop());return}
  stream=mic
  stream.getAudioTracks()[0].onended=desligar
  if(rede){
   rede.microfone(stream)
   el('voz').classList.add('ativo');el('voz').textContent='Desligar voz'
   return
  }
  fonte=audio.createMediaStreamSource(stream)
  voz=new AudioWorkletNode(audio,'voz')
  voz.port.onmessage=e=>{if(ws?.bufferedAmount<8192&&[...participantes].some(n=>n!==apelido&&!direto(n)))enviar(e.data)}
  fonte.connect(voz).connect(audio.destination)
  el('voz').classList.add('ativo');el('voz').textContent='Desligar voz'
  enviar('mic 1')
  atualizarFaixa(stream.getAudioTracks()[0])
 }catch(e){
  if(pedido===versao){desligar();aviso(e.name==='NotAllowedError'?'Microfone bloqueado. Confira a permissão do site.':'Não foi possível iniciar o microfone.')}
 }finally{if(pedido===versao)el('voz').disabled=false}
}
el('ouvir').onclick=()=>{
 ouvindo=!ouvindo;rede?.ouvir()
 for(const p of pares.values())p.gain.gain.value=Number(ouvindo)
 el('ouvir').textContent=ouvindo?'Silenciar vozes':'Ouvir vozes'
 audio?.resume()
}
function tocar(bytes){
 if(!ouvindo||!audio||audio.state!=='running')return
 const n=bytes[0],nome=new TextDecoder().decode(bytes.subarray(1,n+1))
 if(direto(nome)&&pares.get(nome).recebe)return
 const pcm=new Int16Array(bytes.buffer.slice(n+1))
 const b=audio.createBuffer(1,pcm.length,16000),data=b.getChannelData(0)
 for(let i=0;i<pcm.length;i++)data[i]=pcm[i]/32768
 const som=audio.createBufferSource();som.buffer=b;som.connect(audio.destination)
 let t=fila.get(nome)??0
 if(t<audio.currentTime||t>audio.currentTime+.24)t=audio.currentTime+.05
 som.start(t);fila.set(nome,t+b.duration)
}
let camadasCidade=[]
function ambienteCidade(){
 if(!audio||!jogo)return
 if(camadasCidade[0]?.context!==audio){
  camadasCidade=Array.from({length:6},(_,k)=>{
   const b=audio.createBuffer(1,16000*12,16000)
   const p=jogo._camadaSom(k)
   b.getChannelData(0).set(new Float32Array(jogo.HEAPU8.buffer,p,b.length))
   const fonte=audio.createBufferSource(),ganho=audio.createGain()
   ganho.gain.value=0;fonte.buffer=b;fonte.loop=true
   fonte.connect(ganho).connect(audio.destination);fonte.start()
   return ganho
  })
 }
 const p=jogo._volumesCidade()
 const volumes=new Float32Array(jogo.HEAPU8.buffer,p,camadasCidade.length)
 camadasCidade.forEach((g,i)=>g.gain.setTargetAtTime(volumes[i],audio.currentTime,.085))
}
// Passos, batida e freada usam as amostras do motor (mecanica/efeitos.h).
const duracaoEfeito=[1920,11200,32000]
let sonsEfeito
function efeitosJogador(){
 if(!jogo?._volumesEfeitos)return
 const p=jogo._volumesEfeitos(),v=Array.from(new Float32Array(jogo.HEAPU8.buffer,p,3))
 if(!audio)return
 if(sonsEfeito?.audio!==audio){
  const amostras=duracaoEfeito.map((n,k)=>{
   const q=jogo._amostrasEfeito(k),b=audio.createBuffer(1,n,16000)
   b.getChannelData(0).set(new Float32Array(jogo.HEAPU8.buffer,q,n));return b
  })
  const pneu=audio.createBufferSource(),ganho=audio.createGain()
  ganho.gain.value=0;pneu.buffer=amostras[2];pneu.loop=true
  pneu.connect(ganho).connect(audio.destination);pneu.start()
  sonsEfeito={audio,amostras,ganho}
 }
 sonsEfeito.ganho.gain.setTargetAtTime(v[2]*.3,audio.currentTime,.03)
 for(const [k,nivel] of [[0,.22],[1,.75]])if(v[k]){
  const s=audio.createBufferSource(),g=audio.createGain()
  s.buffer=sonsEfeito.amostras[k];g.gain.value=v[k]*nivel;s.connect(g).connect(audio.destination);s.start()
 }
}
// Buzinas da rua, a de quem dirige e a campainha (mecanica/buzina.h).
let sonsBuzina,naViatura=false
function buzinas(){
 if(!jogo?._buzinas)return
 const v=Array.from(new Float32Array(jogo.HEAPU8.buffer,jogo._buzinas(),16))
 if(!audio)return
 if(sonsBuzina?.audio!==audio){
  const [carro,sino]=[[3,8000],[4,9600]].map(([k,n])=>{
   const q=jogo._amostrasEfeito(k),b=audio.createBuffer(1,n,16000)
   b.getChannelData(0).set(new Float32Array(jogo.HEAPU8.buffer,q,n));return b
  })
  const fonte=audio.createBufferSource(),ganho=audio.createGain()
  ganho.gain.value=0;fonte.buffer=carro;fonte.loop=true;fonte.connect(ganho).connect(audio.destination);fonte.start()
  sonsBuzina={audio,carro,sino,fonte,ganho}
 }
 const t=audio.currentTime,b=sonsBuzina
 if(v[0])b.fonte.playbackRate.value=v[1]
 b.ganho.gain.setTargetAtTime(v[0],t,.008)
 if(v[2]){
  const s=audio.createBufferSource(),g=audio.createGain();s.buffer=b.sino;g.gain.value=v[2];s.connect(g).connect(audio.destination);s.start()
 }
 for(let k=0;k<v[3];k++){
  const [volume,tom,duracao]=v.slice(4+k*3,7+k*3),inicio=t+(duracao<0?.34:0),fim=inicio+Math.abs(duracao)
  const s=audio.createBufferSource(),g=audio.createGain()
  s.buffer=b.carro;s.loop=true;s.playbackRate.value=tom
  g.gain.setValueAtTime(0,inicio);g.gain.linearRampToValueAtTime(volume,inicio+.012);g.gain.setValueAtTime(volume,fim);g.gain.linearRampToValueAtTime(0,fim+.03)
  s.connect(g).connect(audio.destination);s.start(inicio);s.stop(fim+.05)
 }
}
let sirene,ganhoSirene
function efeitos(f,tiro,alarme,carro){
 if(!audio)return
 let forca=1
 if(f&&carro&&jogo?._somCarro)[f,forca]=new Float32Array(jogo.HEAPU8.buffer,jogo._somCarro(),2)
 const t=audio.currentTime
 if(alarme)sirene.frequency.setTargetAtTime(880+260*Math.sin(t*3.8),t,.025)
 ganhoSirene.gain.setTargetAtTime(alarme ? .05 : 0,t,.015)
 motor.frequency.setTargetAtTime(f||42,t,.06)
 volume.gain.setTargetAtTime(f ? .042*forca : 0,t,.03)
 if(tiro){
  const b=audio.createBuffer(1,4800,48000),d=b.getChannelData(0)
  for(let i=0;i<d.length;i++)d[i]=(Math.random()-.5)*Math.exp(-i/850)
  const s=audio.createBufferSource();s.buffer=b;s.connect(audio.destination);s.start()
 }
}
// Uma conexão WebRTC bidirecional por par. A sala retransmite áudio quando necessário.
let participantes=[],apelido='',ativos=[]
const pares=new Map()
function direto(n){return pares.get(n)?.pc.connectionState==='connected'}
function atualizarFaixa(track){
 for(const p of pares.values())p.tx?.sender.replaceTrack(track).catch(()=>p.pc.close())
}
function limparPar(n){
 const p=pares.get(n)
 if(!p)return
 pares.delete(n);p.pc.close();p.gain.disconnect();fila.delete(n)
}
function criarPar(n){
 if(pares.has(n))return pares.get(n)
 const pc=new RTCPeerConnection(),gain=audio.createGain()
 gain.gain.value=Number(ouvindo);gain.connect(audio.destination)
 const tx=apelido<n&&pc.addTransceiver('audio',{direction:'sendrecv'})
 const p={pc,gain,tx,candidatos:[],recebe:false}
 pares.set(n,p)
 if(stream&&tx)tx.sender.replaceTrack(stream.getAudioTracks()[0]).catch(()=>pc.close())
 const sinal=rtc=>{if(pares.get(n)===p)enviar(JSON.stringify({para:n,rtc}))}
 pc.onicecandidate=e=>{if(e.candidate)sinal({ice:e.candidate})}
 pc.ontrack=e=>{
  p.fonte=audio.createMediaStreamSource(new MediaStream([e.track]))
  p.fonte.connect(gain)
  e.track.onunmute=()=>p.recebe=true
  e.track.onmute=()=>p.recebe=false
  p.recebe=!e.track.muted
 }
 if(apelido<n)pc.createOffer().then(o=>pc.setLocalDescription(o)).then(()=>sinal({sdp:pc.localDescription})).catch(()=>pc.close())
 return p
}
async function sinalizar(n,rtc){
 if(!audio||!participantes.includes(n)||!window.RTCPeerConnection)return
 const p=criarPar(n),pc=p.pc
 try{
  if(rtc.sdp){
   await pc.setRemoteDescription(rtc.sdp)
   if(rtc.sdp.type==='offer'){
    p.tx=pc.getTransceivers()[0];p.tx.direction="sendrecv";if(stream)await p.tx.sender.replaceTrack(stream.getAudioTracks()[0])
    await pc.setLocalDescription(await pc.createAnswer())
    enviar(JSON.stringify({para:n,rtc:{sdp:pc.localDescription}}))
   }
   for(const c of p.candidatos.splice(0))await pc.addIceCandidate(c)
  }else if(rtc.ice){
   if(pc.remoteDescription)await pc.addIceCandidate(rtc.ice)
   else p.candidatos.push(rtc.ice)
  }
 }catch{pc.close()}
}
function lista(data){
 participantes=data.sala;ativos=data.voz
 el('online').textContent=participantes.length+'/8'
 el('nomes').textContent=participantes.map(n=>n+(ativos.includes(n)?' ● voz':'')).join('   ·   ')
 for(const n of pares.keys())if(!participantes.includes(n))limparPar(n)
 if(audio&&window.RTCPeerConnection)for(const n of participantes){
  if(n!==apelido&&(ativos.includes(n)||ativos.includes(apelido)))criarPar(n)
 }
}
const toque=matchMedia('(any-pointer:coarse)')
const mosaico=new Map()
let buscando=0
function miniMapa(ox,oy,k,cx,cy,rx,ry){
 const escala=mapaMundoPorPixel*k,lado=512*escala
 const x0=ox+mapaMinX*k,y0=oy+mapaMinY*k
 for(let i=Math.max(0,Math.floor((cx-rx-x0)/lado));i<=Math.min(12,Math.floor((cx+rx-x0)/lado));i++)
 for(let j=Math.max(0,Math.floor((cy-ry-y0)/lado));j<=Math.min(8,Math.floor((cy+ry-y0)/lado));j++){
  const chave=i+'_'+j
  let img=mosaico.get(chave)
  if(!img){
   if(buscando>=2)continue
   img=new Image();img.decoding='async';buscando++
   img.onload=()=>buscando--
   img.onerror=()=>{buscando--;setTimeout(()=>mosaico.delete(chave),5000)}
   img.src='dados/partes/m'+chave+'.png'
  }
  mosaico.delete(chave);mosaico.set(chave,img)
  if(img.naturalWidth)ctx.drawImage(img,x0+i*lado,y0+j*lado,img.naturalWidth*escala,img.naturalHeight*escala)
 }
 while(mosaico.size>24)mosaico.delete(mosaico.keys().next().value)
}
// Um quadrante por vez, priorizando a posição atual mesmo após teleporte.
let baixando=false
async function carregarEntorno(x,y){
 if(baixando||!window.setoresSantos?.size)return
 const ix=Math.floor(x/1024),iy=Math.floor(y/1024)
 let chave,menor=Infinity
 for(let i=ix-1;i<=ix+1;i++)for(let j=iy-1;j<=iy+1;j++){
  const id=i+'_'+j
  if(!setoresSantos.has(id))continue
  const d=Math.hypot(Math.max(0,Math.abs(x-i*1024-512)-512),Math.max(0,Math.abs(y-j*1024-512)-512))
  if(d<menor&&d<=560){menor=d;chave=id}
 }
 if(!chave)return
 baixando=true;setoresSantos.delete(chave)
 try{
  const r=await fetch('dados/partes/'+chave+'.bin')
  if(!r.ok)throw Error(r.status)
  const bytes=new Uint8Array(await r.arrayBuffer())
  const ptr=jogo._reservarTerreno(bytes.length)
  if(!ptr)throw Error('Bloco inválido')
  jogo.HEAPU8.set(bytes,ptr)
  if(!jogo._instalarTerreno())throw Error('Terreno inválido')
 }catch(e){
  console.warn('Terreno',chave,e)
  setTimeout(()=>setoresSantos.add(chave),4000)
 }finally{baixando=false}
}
// Caminho pelas ruas até o destino, calculado em mecanica/rota.h.
let versaoRota=0,corRota='',pontosRota=[]
function desenharRota(ox,oy,k,x,y,map){
 const nova=jogo._versaoRota?.()??0
 if(!nova){versaoRota=0;return}
 if(nova!==versaoRota){
  versaoRota=nova
  const [cor,...n]=jogo.UTF8ToString(jogo._lerRota()).split(' ').map(Number)
  corRota='#'+cor.toString(16).padStart(6,'0');pontosRota=n
 }
 ctx.beginPath();ctx.moveTo(ox+x*k,oy+y*k)
 for(let i=0;i<pontosRota.length;i+=2)ctx.lineTo(ox+pontosRota[i]*k,oy+pontosRota[i+1]*k)
 ctx.lineJoin='round'
 ctx.strokeStyle='#080d14bf';ctx.lineWidth=map?5:7.5;ctx.stroke()
 ctx.strokeStyle=corRota;ctx.lineWidth=map?2.6:4.5;ctx.stroke()
}
const regiao=new Image();regiao.decoding='async'
let ultimaLinha,percurso,paradas
function desenharLinha(id,ox,oy,k){
 if(ultimaLinha!==id){
  percurso=new Path2D();paradas=[]
  for(const parte of jogo.UTF8ToString(jogo._itinerario()).trim().split('\n')){
   const [via,pontos]=parte.split('|')
   const coords=via.trim().split(' ').map(Number)
   for(let i=0;i<coords.length;i+=2){
    const x=ox+coords[i]*k,y=oy+coords[i+1]*k
    if(i)percurso.lineTo(x,y)
    else percurso.moveTo(x,y)
   }
   if(!pontos.trim())continue
   const pares=pontos.trim().split(' ').map(Number)
   for(let i=0;i<pares.length;i+=2)paradas.push([ox+pares[i]*k,oy+pares[i+1]*k])
  }
  ultimaLinha=id
 }
 ctx.strokeStyle='#ffbd50';ctx.lineWidth=2;ctx.stroke(percurso)
 for(const [x,y] of paradas){ponto(x,y,2.4,'#0c1826');ponto(x,y,1.6,'#ffbd50')}
}
// Linhas do VLT, de mecanica/vlt.h. O traçado é lido uma vez; os trens, a cada quadro.
let viasVLT,estacoesVLT
function desenharVLT(ox,oy,k,map){
 if(!viasVLT){
  const linhas=jogo.UTF8ToString(jogo._tracadoVLT()).split('\n').map(l=>l.trim().split(' ').map(Number))
  estacoesVLT=linhas.pop();viasVLT=new Path2D()
  for(const l of linhas)for(let i=0;i<l.length;i+=2)i?viasVLT.lineTo(l[i],l[i+1]):viasVLT.moveTo(l[i],l[i+1])
 }
 const trens=jogo.UTF8ToString(jogo._trensVLT()).trim()
 if(!trens)return
 ctx.save();ctx.translate(ox,oy);ctx.scale(k,k)
 ctx.strokeStyle='#00a5ad';ctx.lineWidth=(map?2:3)/k;ctx.stroke(viasVLT);ctx.restore()
 for(let i=0;i<estacoesVLT.length;i+=2){
  const x=ox+estacoesVLT[i]*k,y=oy+estacoesVLT[i+1]*k
  ponto(x,y,map?3.6:5,'#00565c');ponto(x,y,map?1.8:2.6,'#fff')
 }
 if(map){caixa(312,634,64,26);ponto(328,647,5,'#00a5ad');rotulo('VLT',340,652,14)}
 const n=trens.split(' ')
 for(let i=0;i<n.length;i+=2)ponto(ox+n[i]*k,oy+n[i+1]*k,map?2.6:4,'#00edda')
}
const mapaMinX=-80*256,mapaMinY=-14*256,mapaMaxX=20*256,mapaMaxY=52*256,mapaMundoPorPixel=4
const centroMapaX=(mapaMinX+mapaMaxX)/2,centroMapaY=(mapaMinY+mapaMaxY)/2
const verde='#60efc9', fundo='rgba(7,22,36,.9)'
function caixa(x,y,w,h){
 ctx.fillStyle=fundo;ctx.beginPath();ctx.roundRect(x,y,w,h,14);ctx.fill()
}
function rotulo(text,x,y,tam=18,cor='#fff',alinha='left'){
 ctx.fillStyle=cor;ctx.textAlign=alinha;ctx.font='bold '+tam+'px system-ui';ctx.fillText(text,x,y)
}
function ponto(x,y,r,cor){
 ctx.fillStyle=cor;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill()
}
const falas=[
 ['E aí, Nathan! Pega esse MacLixo e leva lá','pra aquele playsson safado.'],
 ['E o que ele pediu?'],
 ['Ele pediu um BigMac e umas batatinha.','E eu dei até uma cuspida de presente!'],
 ['Pô, mas o cara pediu sem molho!'],
 ['É, mas eu não pude me conter!']
]
const convite=[
 ["Você sai às quatro, né?", "Bora pro Cine Arte mais tarde?"],
 ["Saio às quatro. Mas e aí, qual é o filme", "que tá passando lá?"],
 ["Ih, nem vi direito... mas acho que tá passando", "Mocambinho, o Filme."],
 ["Fechado. Às 16h20 na praça — mas antes", "a gente fuma um baseado pra entrar no clima."],
 ["Se depender de mim, a gente nem lembra", "que o filme começou."]
]
const vozesMac=[]
let vozMac,indiceMac=-1,tempoMac=0
async function carregarFalas(inicio){
 const contexto=audio
 for(let i=inicio;i<inicio+5&&contexto===audio;i++){
  try{
   const resposta=await fetch('dados/mac-'+i+'.wav?v=13')
   const buffer=await contexto.decodeAudioData(await resposta.arrayBuffer())
   if(audio===contexto)vozesMac[i]=buffer
  }catch{console.warn('Fala indisponível',i)}
 }
}
function sincronizarFala(i,t){
 if(vozMac&&(i!==indiceMac||Math.abs(audio.currentTime-tempoMac-t)>.25)){
  vozMac.stop();vozMac=null
 }
 const b=vozesMac[i]
 if(!vozMac&&audio&&b&&t>=0&&t<b.duration){
  indiceMac=i;tempoMac=audio.currentTime-t
  vozMac=audio.createBufferSource();vozMac.buffer=b;vozMac.connect(audio.destination);vozMac.start(0,t)
 }
}
function legenda(fala,tipo,i){
 const texto=tipo===1?convite:falas
 const margull=tipo===1?fala%2===0:fala%2===1
 caixa(219,538,842,148)
 rotulo(margull?'NATHAN':'ATENDENTE  •  MACLIXO',249,574,17,margull?verde:'#ffce52')
 rotulo('Espaço ou toque para pular',1030,574,15,'white','right')
 texto[i].forEach((txt,j)=>rotulo(txt,640,texto[i].length===1?634:617+j*35,24,'white','center'))
}
function retangulo(x,y,w,h,r,cor){
 ctx.fillStyle=cor;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill()
}
function app(x,y,v){
 const [topo,ativo,retirado,total,tx,ty]=v.slice(26,32).map(Number)
 const mac=total<=1&&(!ativo||!retirado),dist=Math.hypot(tx-x,ty-y),k=Math.min(1.65,145/Math.max(1,dist))
 const vermelho='#e41439',escuro='#181923',cinza='#646576'
 ctx.save();ctx.translate(948,topo)
 ctx.shadowBlur=18;ctx.shadowColor='#0009'
 retangulo(-3,108,310,106,4,'#444751')
 retangulo(0,0,304,630,43,'#71747f');ctx.shadowBlur=0
 retangulo(2,2,300,626,41,'#101018');retangulo(10,10,284,610,34,'#fffafa')
 retangulo(10,10,284,150,34,vermelho);retangulo(107,17,90,23,12,'#111018')
 rotulo(new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}),37,34,13)
 for(let n=0;n<4;n++)retangulo(222+5*n,31-2*n,3,4+2*n,1,'white')
 retangulo(249,25,19,10,3,'white');retangulo(269,28,2,4,1,'white')
 ctx.font='italic 900 33px system-ui';ctx.fillText('iFoda',30,85)
 ctx.beginPath();ctx.moveTo(44,90);ctx.quadraticCurveTo(60,104,76,90);ctx.strokeStyle='white';ctx.lineWidth=3;ctx.stroke()
 rotulo('ENTREGADOR',134,82,12);ponto(260,70,16,'#b31130');rotulo('×',260,77,23,'white','center')
 const ox=152-(tx-x)*k/2,oy=212-(ty-y)*k/2
 ctx.save();ctx.beginPath();ctx.rect(10,112,284,207);ctx.clip()
 ctx.fillStyle='#344c58';ctx.fillRect(10,112,284,207)
 miniMapa(ox-x*k,oy-y*k,k,152,215,143,105)
 ctx.setLineDash([5,4]);ctx.strokeStyle=vermelho;ctx.beginPath();ctx.moveTo(ox,oy);ctx.lineTo(304-ox,424-oy);ctx.stroke()
 ponto(304-ox,424-oy,13,vermelho);ponto(304-ox,424-oy,5,'white')
 ponto(ox,oy,11,'white');ponto(ox,oy,8,'#216bff')
 caixa(20,122,97,26);rotulo('Ver mapa',68,140,13,'white','center')
 rotulo('© colaboradores do OpenStreetMap',282,308,11,'white','right');ctx.restore()
 const semConta=carreira.suspensa&&!ativo,procurando=!semConta&&!ativo&&!carreira.oferta
 rotulo(semConta?'CONTA SUSPENSA':ativo?(retirado?'EM ENTREGA':'EM RETIRADA'):'NOVO PEDIDO',29,349,13,vermelho)
 if(carreira.valor)rotulo(reais(carreira.valor),275,349,15,'#13835f','right')
 rotulo(procurando?'Procurando…':mac||semConta?'MacLixo':ativo&&retirado?'Até o cliente':'Até a retirada',29,383,20,escuro)
 rotulo(procurando||semConta?'—':Math.ceil(dist)+' m',275,382,17,escuro,'right')
 rotulo(semConta?'Pegue entregas por fora no balcão':procurando?(carreira.saldo<0?'Devendo, você recebe menos pedidos':'Nenhum pedido por perto'):
  !ativo&&carreira.valor?(carreira.paradas>1?'2 entregas':'Cliente a '+Math.round(carreira.distancia)+' m')+' • pagam '+reais(carreira.cobrado):
  mac?'Othon Feliciano × Av. Anna Costa':ativo&&retirado?'Entregue a pé ao cliente':'Siga o marcador vermelho',29,409,13,cinza)
 retangulo(29,432,246,1,0,'#e4dde1');
 rotulo('Saldo',29,459,15,escuro);rotulo(reais(carreira.saldo),275,459,17,carreira.saldo<0?vermelho:'#13835f','right')
 const podeMoto=carreira.moto||carreira.saldo>=15000
 retangulo(24,472,256,36,9,carreira.moto?'#e3f3ec':'#f0e9ec')
 rotulo(carreira.moto?'✓  Moto elétrica própria':(toque.matches?'':'B   ')+'Moto elétrica • R$ 150,00',152,495,13,podeMoto?'#13835f':cinza,'center')
 retangulo(24,515,256,54,17,semConta||procurando?'#8c8791':vermelho)
 rotulo(semConta?'Sem acesso ao app':procurando?'Aguarde':ativo?(mac?'Receber pacote':retirado?'Confirmar entrega':'Confirmar retirada'):'Aceitar pedido',152,548,18,'white','center')
 rotulo('L   Confirmar      Tab   Guardar',152,593,13,cinza,'center')
 retangulo(106,606,92,5,3,escuro);ctx.restore()
}
// Estado da carteira e das missões enviado pelo motor na quinta linha do painel.
let carreira={saldo:0}
function reais(c){return (c<0?'-':'')+'R$ '+(Math.abs(c)/100).toFixed(2).replace('.',',')}
function lerCarreira(linha){
 if(!linha){carreira={saldo:0};return}
 const t=linha.split('\t')
 const [saldo,,,tempo,,,resta,alvo,x,y,valor,distancia,moto,suspensa,oferta,fase,espera,perto,cobrado,missao,paradas]=t.map(Number)
 carreira={saldo,titulo:t[1],objetivo:t[2],tempo,cartaz:t[4],texto:t[5],resta,alvo,x,y,valor,distancia,moto,suspensa,oferta,fase,espera,perto,cobrado,missao,paradas}
}
function painelCarreira(mobile){
 const c=carreira
 if(c.titulo&&!telefone){
  // No celular, fica logo abaixo dos atalhos, que têm altura mínima em pixels.
  const px=mobile?454:26,py=mobile?Math.max(96,18+720*48/(canvas.clientHeight||360)):76
  retangulo(px,py,372,58,4,'rgba(5,9,15,.74)');retangulo(px,py,4,58,2,'#ffc414')
  rotulo(c.titulo,px+16,py+22,13,'#ffc414');rotulo(c.objetivo,px+16,py+45,15)
  if(c.tempo>=0){
   const s=Math.ceil(c.tempo)
   textoVice(Math.floor(s/60)+':'+String(s%60).padStart(2,'0'),px+362,py+23,18,s<30?'#ff5252':'white','right')
  }
 }
 if(c.fase===1||c.fase===2){
  textoVice(c.fase===1?'POLÍCIA: ENCOSTA AÍ!':'REVISTA',640,214,34,'#8ad4ff','center',true)
  textoVice(c.fase===1?'Pare em '+Math.ceil(c.espera)+' s ou fuja':'Fique parado • '+Math.ceil(c.espera)+' s',640,246,19,'white','center')
 }
 if(c.texto){
  const alfa=Math.max(0,Math.min(1,c.resta))
  if(c.cartaz)textoVice(c.cartaz,640,310,44,'#ffc414','center',true,alfa)
  textoVice(c.texto,640,c.cartaz?348:600,21,'white','center',false,alfa)
 }
}
// Partida solo guardada neste navegador.
const chavePartida='grb-partida'
let marcaSalva='',proximoSalvo=0
function partidaSalva(){
 try{const s=localStorage.getItem(chavePartida);return s?.startsWith('GRB ')?s:''}catch{return ''}
}
function salvarPartida(forcar=false){
 if(!rodando||ws||rede||!jogo||testeMapa)return
 const agora=performance.now(),marca=carreira.saldo+' '+carreira.missao+' '+totalEntregas
 if(!forcar&&marca===marcaSalva&&agora<proximoSalvo)return
 const dados=jogo.UTF8ToString(jogo._salvar())
 if(!dados)return
 try{localStorage.setItem(chavePartida,dados)}catch{}
 marcaSalva=marca;proximoSalvo=agora+30000
}
let totalEntregas=0
let telefone=false,cena=false,pausado=false,arma=false,sens=50
try{sens=Number(localStorage.getItem('santos-sens'))||50}catch{}

let emMapa=false,ultimoBairro='',ultimoVeiculo='',veiculoMostrado='',ultimaRua='',ateBairro=0,ateVeiculo=0,ateRua=0
// En el mismo orden que frota::fichas en mecanica/tipos_veiculo.h.
const FROTA=['Uno','Civic','Corolla','Hilux','Kombi','BMW E30','Porsche 911','Palio','Camaro']
function nomeVeiculoWeb(car,modelo,bike,tipoBike,bus){
 if(car){
  if(modelo>=0x434d00&&modelo<0x434d04)return 'Caminhão leve'
  if(FROTA[modelo-0x465200])return FROTA[modelo-0x465200]
  switch(modelo){
   case 0x313945:return 'Força Tática'
   case 0x474f4c:return 'Volkswagen Gol'
   case 0x43454c:return 'Celta'
   case 0x474d53:return 'Guarda Municipal'
   case 1:return 'Esportivo'
   case 2:return 'Utilitário'
   case 0x1d86ae:return 'Compacto'
   case 0xf7f1e0:return 'Sedã'
   case 0xf1ae26:return 'Cupê'
   case 0x41526b:return 'Executivo'
   case 0x8f4541:return 'Clássico'
   case 0x235954:return 'Perua'
   case 0xcac7c3:return 'Hatch'
   case 0x282637:return 'Noturno'
   default:return 'Turismo'
  }
 }
 if(bike)return tipoBike===2?'Motocicleta':tipoBike===1?'Moto Elétrica':'Bicicleta'
 if(bus!=='-')return bus==='VLT'?bus:'Circular '+bus
 return ''
}
function textoVice(txt,x,y,tam,cor,alinha='right',italico=false,alpha=1){
 ctx.save()
 ctx.globalAlpha=alpha
 ctx.textAlign=alinha
 ctx.font=(italico?'italic ':'')+'900 '+tam+'px system-ui'
 ctx.lineJoin='round'
 ctx.fillStyle='rgba(4,7,13,.75)'
 ctx.fillText(txt,x+2,y+2.5)
 ctx.strokeStyle='#05080f'
 ctx.lineWidth=Math.max(3,tam*.18)
 ctx.strokeText(txt,x,y)
 ctx.fillStyle=cor
 ctx.fillText(txt,x,y)
 ctx.restore()
}
function iconeArmaWeb(id,x,y){
 ctx.save();ctx.translate(x,y)
 const bloco=(rx,ry,rw,rh,r=2)=>{
  retangulo(rx+1.5,ry+1.5,rw,rh,r,'rgba(5,8,15,.85)')
  retangulo(rx,ry,rw,rh,r,'#f4f8fb')
 }
 if(id===0){
  bloco(25,27,32,22,6)
  for(let i=0;i<4;i++)bloco(26+i*8,19,6.5,11,3)
  bloco(19,32,9,13,4)
 }else if(id===1){
  bloco(18,22,42,11,2);bloco(45,31,12,22,2);bloco(36,33,10,7,2)
 }else if(id===2){
  bloco(14,25,54,13,3);bloco(22,36,12,17,2);bloco(44,36,11,15,2);bloco(24,20,26,5,2)
 }else if(id===3){
  bloco(13,22,32,8,2);bloco(33,20,14,13,2);bloco(45,29,12,22,3)
 }else if(id===4){
  bloco(10,25,46,7,2);bloco(22,32,22,6,2);bloco(53,27,19,16,3)
 }else if(id===5){
  bloco(10,24,46,9,2);bloco(33,33,9,18,2);bloco(48,33,9,15,2);bloco(55,26,17,13,2)
 }else{
  bloco(8,26,50,6,2);bloco(25,18,22,6,2);bloco(36,32,8,14,2);bloco(56,27,18,14,2)
 }
 ctx.restore()
}
// Troca o texto e o ícone só quando mudam, porque o painel roda a cada quadro.
function rotularBotao(b,texto,icone){
 const s=b.querySelector('span'),u=b.querySelector('use')
 if(s.textContent!==texto)s.textContent=texto
 if(icone&&u.getAttribute('href')!=='#i-'+icone)u.setAttribute('href','#i-'+icone)
}
function painel(dados){
 const [info,bairro,rua,msg,eco,...outros]=dados.split('\n')
 lerCarreira(eco)
 const v=info.split(' ')
 const [x,y,a,speed,car,hp,score,modeloCarro,capArma,tempoJogo,map,pause,hide,gun,mun,mute,shot,hit,reload,bx,by]=v.map(Number)
 posicaoJogador={x,y}
 carregarEntorno(x,y)
 const [bike,servico,fone,topo,ativo,retirado,total,tx,ty,fala,offset,balcao]=v.slice(23,35).map(Number)
 totalEntregas=total
 const bus=v[35],porta=+v[36],linha=v[37],ocupado=+v[39],observando=+v[40],online=+v[42],carona=+(v[43]||-1),caronaPerto=+(v[44]||-1)
 const cenaTipo=Number(v[45]||0)
 if(audio&&servico&&ativo&&!retirado&&Math.hypot(x-tx,y-ty)<140){
  const inicio=total===1?5:0
  if(vozesMac[inicio]===undefined){vozesMac[inicio]=null;carregarFalas(inicio)}
 }
 const entregando=Number(v[52])>0
 const tipoBike=Number(v[54]||0),acaoBike=Number(v[55]||0)
 emMapa=!!map;telefone=!!fone;cena=fala>=0||entregando;pausado=!!pause;arma=!!gun
 if((telefone||emMapa||cena||pause)&&document.pointerLockElement===canvas)document.exitPointerLock()
 const mobile=toque.matches,menu=telefone||emMapa||cena||!!pause
 const veiculo=!!(car||bike),passageiro=carona>=0||bus!=='-'
 const [nivel,vista,busca,restante,detida,alarme]=v.slice(57,63).map(Number)
 const ft=Number(v[56]),botaoFT=el('viatura')
 botaoFT.hidden=ft<0||!!(online||passageiro||cena)
 botaoFT.dataset.key='4';naViatura=ft>=0
 el('buzinar').hidden=!veiculo
 if(ft>=0){
  const rotuloFT=['Giroflex','Sirene','Desligar'][ft]
  rotularBotao(botaoFT,rotuloFT)
 }
 const botaoCam=document.querySelector('[data-key="c"]')
 if(botaoCam)botaoCam.hidden=!(car||carona>=0||observando)
 const modo=menu?'menu':passageiro?'passageiro':car?'carro':bike?'bike':'pe'
 if(modo!==modoAtual){soltarToques();modoAtual=modo}
 el('hud').classList.toggle('menu',menu)
 el('toque').hidden=menu
 el('toque').classList.toggle('veiculo',veiculo)
 const dentro=msg.includes('Enter para sair'),aPe=modo==='pe'&&!dentro
 el('volante').hidden=el('acelerar').hidden=el('mobile-brake').hidden=!veiculo
 el('joystick').hidden=veiculo||passageiro
 const acao=dentro?'Sair':msg.startsWith('Enter para entrar')?'Entrar':carona>=0||car?'Sair':bike?'Descer':bus!=='-'?(porta?'Descer':'Parada'):caronaPerto>=0?'Carona':acaoBike>=4||ocupado===2?'Roubar':acaoBike>0?'Montar':'Entrar'
 rotularBotao(el('mobile-enter'),acao)
 // Acende quando o motor indica algo ao alcance.
 el('mobile-enter').classList.toggle('destaque',modo==='pe'&&(acao!=='Entrar'||msg.startsWith('Enter')||ocupado>0||linha!=='-'))
 el('mobile-run').hidden=!bike
 el('mobile-action').hidden=dentro||!!bike||passageiro
 rotularBotao(el('mobile-action'),car?'Drift':'Pular',car?'freio':'pular')
 // O mesmo lugar do polegar ataca: soca de mãos vazias e atira com a arma.
 el('atacar').hidden=!aPe||(!arma&&!!online)
 // Sem ataque na sala, Pular ocupa o lugar principal.
 el('toque').classList.toggle('semAtaque',aPe&&el('atacar').hidden)
 el('atacar').dataset.key=arma?'Atirar':'5'
 rotularBotao(el('atacar'),arma?'Atirar':'Soco',arma?'mira':'soco')
 el('atirar-esquerda').hidden=!aPe||!arma
 el('chute').hidden=!aPe||arma||!!online
 el('agachar').hidden=el('equipar').hidden=!aPe
 rotularBotao(el('equipar'),!gun?'Arma':gun===6?'Guardar':'Trocar')
 el('recarregar').hidden=!arma||!aPe
 for(const b of travados)if(b.hidden)destravar(b)
 document.querySelector('[data-key="m"]').hidden=dentro
 const botaoL=document.querySelector('[data-key="l"]'),lanche=dentro&&msg.includes('lanche')
 document.querySelector('[data-key="Tab"]').hidden=dentro||!servico
 botaoL.hidden=!lanche&&(dentro||!servico)
 rotularBotao(botaoL,lanche?'Lanche':carreira.perto&&!carreira.suspensa?'Chamar':'Pedido')
 el('voltar').hidden=!(emMapa||pause||telefone)
 if(emMapa&&!regiao.src)regiao.src='dados/regiao.png'
 sincronizarFala(mute||pause||fala<0?-1:fala+cenaTipo*falas.length,offset)
 el('estado').textContent=''
 ambienteCidade()
 efeitos(!mute&&!pause&&!map&&hp&&(car||(bike&&tipoBike===2))?(bike?68+Math.abs(speed)*4.2:42+Math.abs(speed)*3.6):0,shot,(ft===2||alarme)&&!mute&&!pause&&!map&&hp,car)
 const agora=performance.now()/1000
 if(bairro&&bairro!==ultimoBairro){ultimoBairro=bairro;ateBairro=agora+3.8}
 // Com o celular aberto o nome não aparece, então a troca de rua espera ele fechar.
 if(!telefone&&rua!==ultimaRua){ultimaRua=rua;ateRua=rua?agora+3.8:0}
 const veicNomeHud=nomeVeiculoWeb(car,modeloCarro,bike,tipoBike,bus)
 if(veicNomeHud!==ultimoVeiculo){
  ultimoVeiculo=veicNomeHud
  if(veicNomeHud){veiculoMostrado=veicNomeHud;ateVeiculo=agora+3.5}
 }
 ctx.clearRect(0,0,1280,720)
 if(entregando&&!pause){
  retangulo(432,612,416,56,8,'rgba(6,10,16,.88)')
  textoVice('Valeu, Nathan!',640,648,22,'#ffe484','center');return
 }
 if(cena&&!pause){legenda(fala,cenaTipo,Number(v[53]));return}
 if(hide&&!pause&&!map&&!telefone&&hp)return

 if(map&&!regiao.naturalWidth){rotulo('Carregando mapa…',640,360,25,verde,'center');return}
 if(map&&regiao.naturalWidth)ctx.drawImage(regiao,0,0)
 const mx=map?780:128,my=map?360:586,k=map ? .0375 : .57
 const ox=mx-(map?centroMapaX:x)*k,oy=my-(map?centroMapaY:y)*k
 ctx.save()
 if(mobile&&!map){
  const w=canvas.clientWidth,h=canvas.clientHeight,r=Math.min(w*.11,h*.15,62)
  ctx.scale(1280/w,720/h);ctx.translate(r+14,r+(w/h<1.5?54:12));ctx.scale(r/95,r/95);ctx.translate(-mx,-my)
 }
 if(!map){
  ponto(mx,my,103,'#080d14')
  ctx.strokeStyle='rgba(255,115,179,.88)';ctx.lineWidth=2.4
  ctx.beginPath();ctx.arc(mx,my,98.5,0,2*Math.PI);ctx.stroke()
 }
 ctx.beginPath()
 if(map)ctx.rect(300,43,960,634)
 else ctx.arc(mx,my,95,0,2*Math.PI)
 ctx.clip()
 if(map)desenharLinha(v[21]+'/'+v[22],ox,oy,k)
 else {
  ctx.fillStyle='#18445a';ctx.fillRect(0,0,1280,720)
  miniMapa(ox,oy,k,mx,my,106,106)
 }
 desenharVLT(ox,oy,k,map)
 desenharRota(ox,oy,k,x,y,map)
 const procurando=nivel&&!vista&&!map
 if(procurando){
  const [cx,cy,raio,distancia,abertura]=v.slice(63,68).map(Number)
  ctx.beginPath();ctx.arc(ox+cx*k,oy+cy*k,raio*k,0,2*Math.PI)
  ctx.fillStyle='#ffbb4829';ctx.fill();ctx.strokeStyle='#ffbb48c7';ctx.lineWidth=1.5;ctx.stroke()
  ponto(ox+cx*k,oy+cy*k,3,'#ffbb48')
  for(let i=68;i+3<v.length;i+=4)if(+v[i+3]){
   const px=ox+v[i]*k,py=oy+v[i+1]*k,ang=+v[i+2]
   ctx.beginPath();ctx.moveTo(px,py);ctx.arc(px,py,distancia*k,ang-abertura,ang+abertura)
   ctx.closePath();ctx.fillStyle='#368bff63';ctx.fill();ctx.strokeStyle='#1d5bc4e6';ctx.lineWidth=1.4;ctx.stroke()
  }
 }
 for(let i=68;i+3<v.length;i+=4){
  const dx=Number(v[i])-x,dy=Number(v[i+1])-y
  const fator=map||!vista?k:Math.max(k,22/Math.max(.001,Math.hypot(dx,dy)))
  const px=ox+x*k+dx*fator,py=oy+y*k+dy*fator
  ponto(px,py,7,'white');ponto(px,py,5,+v[i+3]&&performance.now()%600<300?'#f34248':'#3384ff')
 }
 if(!online&&carreira.alvo){
  const f=map?1:Math.min(1,88/Math.max(1,k*Math.hypot(carreira.x-x,carreira.y-y)))
  const px=ox+(x+(carreira.x-x)*f)*k,py=oy+(y+(carreira.y-y)*f)*k
  ponto(px,py,9,'#080d14');ponto(px,py,7,'#ffc414');ponto(px,py,2.5,'#080d14')
 }
 if(ativo&&servico){
  const f=map?1:Math.min(1,88/Math.max(1,k*Math.hypot(tx-x,ty-y)))
  const px=ox+(x+(tx-x)*f)*k,py=oy+(y+(ty-y)*f)*k
  ponto(px,py,9,'#080d14');ponto(px,py,7,'#ff3b7f');ponto(px,py,2.5,'white')
 }
 if(map)ponto(ox+bx*k,oy+by*k,8,'#0c1826')
 ponto(ox+bx*k,oy+by*k,6,'#ffb240')
 ctx.save()
 ctx.translate(ox+x*k,oy+y*k);ctx.rotate(a)
 ctx.fillStyle='white';ctx.strokeStyle='#080d14';ctx.lineWidth=3.2;ctx.beginPath()
 ctx.moveTo(13,0);ctx.lineTo(-9,-8);ctx.lineTo(-5,0);ctx.lineTo(-9,8);ctx.closePath();ctx.fill();ctx.stroke()
 ctx.restore()
 ctx.restore()
 if(!map){
  ctx.save()
  if(mobile){
   const w=canvas.clientWidth,h=canvas.clientHeight,r=Math.min(w*.11,h*.15,62)
   ctx.scale(1280/w,720/h);ctx.translate(r+14,r+(w/h<1.5?54:12));ctx.scale(r/95,r/95);ctx.translate(-mx,-my)
  }
  ponto(mx,my-96,11,'#080d14')
  ctx.strokeStyle='#ff73b3';ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(mx,my-96,10.5,0,2*Math.PI);ctx.stroke()
  rotulo('N',mx,my-91,12,'white','center')
  if(mobile&&!telefone&&agora<ateRua)textoVice(ultimaRua,mx-95,my+126,24,'#8ad4ff','left',true,Math.min(1,ateRua-agora))
  ctx.restore()
 }else{
  caixa(800,644,450,27);rotulo('© colaboradores do OpenStreetMap • Google Open Buildings V3',1025,663,13,'white','center')
  rotulo('Linha '+v[21],30,424,21,'#ffbd50')
  rotulo(Number(v[22])?'Volta':'Ida',218,424,16,'white','center')
  return
 }
 // Canto superior direito estilo GTA Vice City: Arma + Hora + Dinheiro + Vida + Estrelas.
 if(!telefone){
  ctx.save()
  if(mobile){
   const w=canvas.clientWidth,h=canvas.clientHeight,s=Math.min(w/1280*1.12,.58)
   ctx.scale(1280/w,720/h);ctx.translate(w-12,w/h<1.5?54:10);ctx.scale(s,s);ctx.translate(-1254,-18)
  }
  const wx=990,wy=24,ww=82,wh=82
  retangulo(wx-3,wy-3,ww+6,wh+6,9,'rgba(5,8,15,.92)')
  retangulo(wx,wy,ww,wh,7,'rgba(13,23,36,.78)')
  ctx.strokeStyle=gun?'#ff73b3':'#8ad4ff';ctx.lineWidth=2.2
  ctx.beginPath();ctx.roundRect(wx,wy,ww,wh,7);ctx.stroke()
  iconeArmaWeb(gun,wx,wy-4)
  if(gun){
   const txtMun=reload>0?'RECARGA':mun+'-'+(capArma||mun)
   textoVice(txtMun,wx+ww/2,wy+wh-8,reload>0?12:14,'white','center')
  }
  const minTot=(inicioRelogio+Math.floor(tempoJogo||0))%(24*60)
  const hh=String(Math.floor(minTot/60)).padStart(2,'0'),mm=String(minTot%60).padStart(2,'0')
  textoVice(['SÁB','DOM','SEG','TER','QUA','QUI','SEX'][Math.floor((inicioRelogio+tempoJogo)/1440)%7],1151,46,15,'#8ad4ff','right')
  textoVice(hh+':'+mm,1248,47,26,'#8ad4ff','right')
  const grana=Math.max(0,Math.min(99999999,score*100))
  textoVice(online?'$'+String(grana).padStart(8,'0'):reais(carreira.saldo),1248,76,26,!online&&carreira.saldo<0?'#ff5252':'#47d16c','right')
  const corVida=hp<35?'#ff2e43':'#ff66a3'
  textoVice('♥ '+String(Math.max(0,hp)).padStart(3,'0'),1248,105,26,corVida,'right')
  const est=online?0:nivel
  for(let i=0;i<6;i++){
   const sx=1236-i*37
   if(i<est){
    const acesa=vista||performance.now()%860<520
    textoVice('★',sx,138,27,acesa?'#ffd24a':'#8e6b2c','center')
   }else{
    ctx.fillStyle='rgba(6,11,18,.38)';ctx.textAlign='center';ctx.font='900 25px system-ui'
    ctx.fillText('★',sx,137)
   }
  }
  if(est&&detida)textoVice('PRISÃO EM '+restante+' s',1248,164,16,'#ff5252','right')
  ctx.restore()
  // Canto inferior direito: nome do veículo e do bairro com fade estilo GTA Vice City.
  if(!mobile){
   if(agora<ateRua)textoVice(ultimaRua,1244,594,23,'#8ad4ff','right',true,Math.min(1,ateRua-agora))
   if(agora<ateVeiculo&&veiculoMostrado)
    textoVice(veiculoMostrado,1244,630,26,'#62f5d6','right',true,Math.min(1,ateVeiculo-agora))
   if(agora<ateBairro&&ultimoBairro)
    textoVice(ultimoBairro,1244,672,34,'#ff7bb8','right',true,Math.min(1,ateBairro-agora))
  }
 }
 // Canto superior esquerdo: caixa de ajuda contextual estilo GTA Vice City (somente quando necessária).
 const dicasMont=['','Enter · Pedalar','Enter · Subir na moto elétrica','Enter · Subir na moto','Enter · Roubar bike','Enter · Roubar moto elétrica','Enter · Roubar moto']
 const nomeMont=tipoBike===2?'moto':tipoBike===1?'moto elétrica':'bicicleta'
 let dica=''
 if(msg)dica=mobile?msg.replace(/^Espaço • /,'Pular • '):msg
 else if(!mobile){
  if(carreira.perto)dica=carreira.suspensa?'Pressione L para pegar uma entrega por fora':'Pressione L para chamar para o breque'
  else if(servico&&ativo&&retirado&&Math.hypot(tx-x,ty-y)<5)
   dica=bike?'Pare e pressione Enter para descer':Math.hypot(tx-x,ty-y)>2?'Aproxime-se do cliente':'Pressione L para entregar o pacote'
  else if(balcao)
   dica=bike?'Pare e pressione Enter para descer da '+nomeMont:'Pressione L para receber o pacote'
  else if(bus!=='-'&&porta)dica='Pressione Enter para desembarcar'
  else if(linha!=='-')dica='Pressione Enter para embarcar na linha '+linha
  else if(acaoBike>0&&!gun&&!observando)dica=dicasMont[acaoBike]
  else if(!car&&!bike&&bus==='-'&&!gun&&!observando){
   if(ocupado===2)dica='Enter · Roubar viatura'
   else if(ocupado)dica='Enter · Tomar carro'
  }else if(observando)dica='F voltar à margem   •   C mudar ângulo'
 }
 if(dica){
  ctx.font='bold 16px system-ui'
  const larg=Math.max(180,Math.min(490,ctx.measureText(dica).width+36))
  const hy=mobile?492:24,hx=mobile?Math.round(640-larg/2):26
  retangulo(hx,hy,larg,44,4,'rgba(5,9,15,.84)')
  retangulo(hx,hy,4,44,2,'#ff73b3')
  rotulo(dica,hx+16,hy+28,dica.length>42?14:16,'white','left')
 }
 if(!online&&!pause&&hp)painelCarreira(mobile)
 if(topo<735&&servico)app(x,y,v)

 for(const item of outros)if(item){
  const [n,X,Y,vida]=item.split(' ');caixa(X-74,Y-25,148,31);rotulo(n+' · '+vida,+X,Y-4,15,verde,'center')
 }
 if(gun&&hp&&!pause&&!telefone){
  ctx.save();ctx.translate(640,360)
  ctx.strokeStyle=hit>0?'#ff5236':'white';ctx.lineWidth=2.6;ctx.lineCap='butt'
  ctx.beginPath()
  for(let i=0;i<4;i++){
   ctx.moveTo(5,0);ctx.lineTo(13,0);ctx.rotate(Math.PI/2)
  }
  ctx.stroke();ponto(0,0,1.7,'white');ctx.restore()
 }
 if(!hp){
  retangulo(0,0,1280,720,0,'rgba(8,4,10,.45)')
  textoVice('SEM VIDA',640,356,52,'#ff4d79','center',true)
  textoVice('Voltando à orla…',640,398,20,'white','center')
 }else if(pause){
  retangulo(0,0,1280,720,0,'rgba(5,9,16,.68)')
  retangulo(415,196,450,328,12,'rgba(9,18,29,.94)')
  ctx.strokeStyle='#ff73b3';ctx.lineWidth=2;ctx.strokeRect(415,196,450,328)
  textoVice('GRB',640,254,36,'#ff7bb8','center',true)
  rotulo('Esc   Continuar',640,306,18,'white','center')
  rotulo('M   Mapa     •     Tab   Celular iFoda',640,344,17,'white','center')
  rotulo('1 / 2 / 7   Armas     •     0   Guardar     •     R   Recarregar     •     Z   Agachar',640,380,15,'white','center')
  rotulo('R (na pausa)   Reiniciar     •     V   Som',640,416,17,'white','center')
  rotulo('−   Sensibilidade do mouse   '+sens+'%   +',640,456,16,'#62f5d6','center')
  rotulo('© OpenStreetMap contributors • Google Open Buildings V3',640,498,12,'#bed0d9','center')
 }
}
let jogo,pacote,animacao,anterior=0,rodando=false,aparencia=0
let posicaoJogador={x:0,y:0}
const VERSAO='61'
let inicioRelogio=0,dadosCidade=null
// Baixa os dados comprimidos e abre no próprio navegador. Se a rede falhar, tenta
// mais uma vez. A sala criada aqui reaproveita os mesmos bytes.
// Os dados comprimidos vêm em partes. PARTES é o mesmo número de arquivos.py.
const PARTES=3
async function baixar(nome,aoLer){
 const r=await fetch(nome+'?v='+VERSAO)
 if(!r.ok||!r.body)throw Error('Não foi possível baixar os dados da cidade.')
 const total=Number(r.headers.get('Content-Length')),leitor=r.body.getReader(),blocos=[]
 let lido=0
 for(;;){
  const {done,value}=await leitor.read()
  if(done)break
  blocos.push(value);lido+=value.length
  if(aoLer)aoLer(lido,total)
  else if(total>=lido)mostrarCarga(lido/total)
 }
 return new Blob(blocos)
}
function mostrarCarga(f){el('carregandoCidade').textContent='Carregando a cidade… '+Math.floor(f*100)+'%'}
async function baixarPartes(){
 const fracao=Array(PARTES).fill(0)
 return new Blob(await Promise.all(fracao.map((_,i)=>baixar('motor.data.gz.'+(i+1),(lido,total)=>{
  if(total<lido)return
  fracao[i]=lido/total;mostrarCarga(fracao.reduce((a,b)=>a+b)/PARTES)
 }))))
}
function carregarDados(){
 return dadosCidade||=(async()=>{
  if(!window.DecompressionStream)throw Error('Atualize o navegador para jogar.')
  const b=await baixarPartes().catch(baixarPartes),marca=new Uint8Array(await b.slice(0,2).arrayBuffer())
  // Alguns servidores já entregam o arquivo aberto.
  return marca[0]===31&&marca[1]===139?await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():await b.arrayBuffer()
 })().catch(e=>{dadosCidade=null;throw e})
}
async function criarMotor(){
 const dados=await carregarDados()
 return Santos3D({canvas,locateFile:nome=>nome+'?v='+VERSAO,getPreloadedPackage:()=>dados})
}
async function ajustarMapa(m){
 let texto=''
 try{
  if(testeMapa)texto=localStorage.getItem('grb-mapa')||''
  if(!texto){const r=await fetch('dados/mapa-ajustes.txt',{cache:'no-cache'});if(r.ok)texto=await r.text()}
 }catch{}
 if(!texto.startsWith('GRBMAPA'))return
 mandarMapa(m,texto,m._ajustarMapa)
}
function mandarMapa(m,texto,funcao){
 const bytes=new TextEncoder().encode(texto),ptr=m._reservarTerreno(bytes.length)
 if(!ptr)return console.warn('Ajustes do mapa: arquivo grande demais')
 m.HEAPU8.set(bytes,ptr)
 const linha=funcao()
 if(linha)console.warn('Ajustes do mapa: linha '+linha+' inválida')
}
// Troca a versão só nesta aba. Quem decide qual vale no jogo é o editor.
function compararMonumento(){
 let texto='GRBMAPA 1\n';try{texto=localStorage.getItem('grb-mapa')||texto}catch{}
 const versoes=[[1,'Original']]
 texto=texto.split('\n').map(l=>{const a=l.split(' ');if(a[0]!=='versao'||a[1]!==testeMonumento)return l;versoes.push([+a[2],a.slice(9).join(' ')]);a[3]=+a[2]===versaoVista?1:0;return a.join(' ')}).join('\n')
 if(!versoes.some(v=>v[0]===versaoVista)){versaoVista=1}
 mandarMapa(jogo,texto,jogo._ajustarMonumentos)
 const barra=el('versoesMonumento');barra.replaceChildren()
 for(const [n,nome] of versoes.sort((a,b)=>a[0]-b[0])){const b=document.createElement('button');b.type='button';b.textContent=n>1?n+'. '+nome:nome;b.setAttribute('aria-pressed',n===versaoVista);b.onclick=()=>{versaoVista=n;compararMonumento();b.blur()};barra.append(b)}
 barra.hidden=false
}
async function preparar(){
 if(jogo)return
 const m=await criarMotor()
 leve=semPlacaDeVideo()
 if(!m._iniciar(leve?1:0))throw Error('Este aparelho precisa de WebGL 2 com aceleração gráfica.')
 m._suavizar(leve?0:bordas);m._perfilGrafico(perfil,toque.matches?256:512);m._efeitosCidade(vidaCidade,chuvaCidade)
 if(new URLSearchParams(location.search).has('chuva'))m.cwrap('comandoDev','string',['string'])('chuva 1') // só para testar
 painelDesempenho.ligar(m,()=>({resolucao:canvas.width+'×'+canvas.height+' ('+Math.round(100*escala3D*perfis[perfil].escala)+'%)',perfil:perfis[perfil].nome+(automatico?' + automático':'')}))
 await ajustarMapa(m)
 jogo=m;m._ajustar(sens);inicioRelogio=m._minutoInicial()
 pacote=m.cwrap('receber','number',['string'])
}
// Um erro do motor deixa a memória dele inutilizável. Recarregue a página e
// ofereça a partida salva, em vez de deixar a imagem parada sem explicação.
const chaveRecuperar='grb-recuperar'
// Controle de videogame no padrão da Gamepad API. Os botões usam as teclas do jogo.
const teclasControle=new Map()
let quadroMenu=0,botoesAntes=[]
function controleAtivo(){
 for(const c of navigator.getGamepads?.()??[])if(c?.connected&&c.mapping==='standard')return c
}
function soltarControle(){for(const k of teclasControle.values())tecla(k,false);teclasControle.clear()}
function teclaDoBotao(i){
 const parado=pausado||emMapa||telefone,veiculo=modoAtual==='carro'||modoAtual==='bike'
 switch(i){
 case 9:return telefone?'Tab':emMapa?'m':'Escape'
 case 8:return 'm'
 case 12:return 'Tab'
 case 13:return 'c'
 case 14:return emMapa?'n':'0'
 case 15:return emMapa?'b':'l'
 case 0:return telefone?'Enter':cena?'Space':pausado?'Escape':emMapa?'m':modoAtual==='carro'?'Space':'Shift'
 case 1:return parado?(emMapa?'m':'Escape'):veiculo?'':arma?'x':'5'
 case 2:return parado||veiculo?'':'Space'
 case 3:return parado?'':'Enter'
 case 4:return parado||veiculo?'':'7'
 case 5:return parado?'':veiculo?'Space':arma?'':'6'
 case 7:return parado||veiculo?'':arma?'Atirar':'5'
 case 10:return modoAtual==='carro'?(naViatura?'4':'g'):modoAtual==='bike'?'g':'z'
 case 11:return 'f'
 }
 return ''
}
function comandosGraduais(dt){
 if(!jogo._analogico)return
 let [x,y]=analogicoToque,gas=-y
 const c=controleAtivo()
 if(c){
  c.buttons.forEach((b,i)=>{
   const on=b.pressed||b.value>.4
   if(on&&!botoesAntes[i]){const k=teclaDoBotao(i);if(k){teclasControle.set(i,k);tecla(k,true)}}
   else if(!on&&teclasControle.has(i)){tecla(teclasControle.get(i),false);teclasControle.delete(i)}
   botoesAntes[i]=on
  })
  const [ex,ey]=folgaCircular(c.axes[0],c.axes[1],.18),[vx,vy]=folgaCircular(c.axes[2],c.axes[3],.18)
  if(modoAtual==='carro'||modoAtual==='bike'){
   const pedal=c.buttons[7].value-c.buttons[6].value
   if(Math.abs(pedal)>.06)gas=pedal
   if(ex)x=modoAtual==='carro'?ex:ex*Math.abs(ex)*.45+ex*.55 // en el coche la curva está en carro.cpp
  }else if(ex||ey){x=ex;gas=-ey}
  const l=Math.hypot(vx,vy)
  if(l&&!pausado&&!emMapa&&!telefone)jogo._girarVista(vx*l*2.7*dt,vy*l*1.7*dt)
 }else if(teclasControle.size)soltarControle()
 jogo._analogico(gas,x)
}
// Fora da partida, o direcional anda pelo menu e A confirma.
function controleNoMenu(){
 quadroMenu=requestAnimationFrame(controleNoMenu)
 if(rodando)return
 const c=controleAtivo();if(!c)return
 c.buttons.forEach((b,i)=>{
  if(b.pressed&&!botoesAntes[i]){
   const k={12:'ArrowUp',13:'ArrowDown',1:'Escape'}[i]
   if(k)window.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true}))
   if(i===0||i===9)document.activeElement?.click?.()
  }
  botoesAntes[i]=b.pressed
 })
}
window.addEventListener('gamepadconnected',()=>{
 if(rodando)aviso('Controle conectado')
 if(!quadroMenu)controleNoMenu()
})
window.addEventListener('gamepaddisconnected',()=>{
 soltarControle();botoesAntes=[]
 if(rodando&&!controleAtivo()&&!pausado&&!emMapa){aviso('Controle desconectado');pulsar('Escape')}
})
function recuperar(erro){
 console.error('Motor interrompido',erro)
 const online=!!(ws||rede)
 rodando=false
 try{sessionStorage.setItem(chaveRecuperar,online?'sala':'solo')}catch{}
 location.reload()
}
function passo(tempo){
 if(!rodando)return
 // No perfil de 30 quadros, deixa passar as vezes que sobram sem repetir a cena.
 const alvo=perfis[perfil].fps
 if(alvo<60&&tempo-anterior<900/alvo){animacao=requestAnimationFrame(passo);return}
 try{avancarQuadro(tempo)}catch(e){recuperar(e)}
}
function avancarQuadro(tempo){
 medirQuadro(tempo,tempo-anterior)
 // Depois de um engasgo, no máximo 60 ms de jogo por quadro: recuperar mais pesaria no quadro seguinte.
 const intervalo=Math.max(0,tempo-anterior),dt=Math.min(ws||rede?.1:.06,intervalo/1000);anterior=tempo
 const w=canvas.clientWidth||960
 const base=Math.min(1600,w*Math.min(devicePixelRatio,1.5))
 const alvo=Math.max(640,Math.round(base*escala3D*(resolucaoFixa?1:perfis[perfil].escala)/16)*16)
 const altura=toque.matches?Math.round(alvo*(canvas.clientHeight||540)/w):alvo*9/16
 const escala=Math.min(1,1600/altura)
 const larguraFinal=Math.round(alvo*escala),alturaFinal=Math.round(altura*escala)
 if(canvas.width!==larguraFinal||canvas.height!==alturaFinal){canvas.width=larguraFinal;canvas.height=alturaFinal}
 comandosGraduais(dt)
 painelDesempenho.antes(intervalo)
 const dados=jogo.UTF8ToString(jogo._quadro(dt,canvas.width,canvas.height))
 painelDesempenho.depois()
 painel(dados);efeitosJogador();buzinas();salvarPartida()
 const saida=jogo.UTF8ToString(jogo._enviar())
 if(saida&&rede)rede.enviar(saida)
 else if(saida&&ws?.bufferedAmount<16384)enviar(saida)
 animacao=requestAnimationFrame(passo)
}
function exibir(solo){
 el('convite').hidden=!rede
 el('cancelar').hidden=true
 el('capa').hidden=el('carregandoCidade').hidden=true
 el('sair').textContent=solo?'Multiplayer':'Sair da sala'
 el('inicio').hidden=true;el('sala').hidden=false
 el('voz').hidden=el('ouvir').hidden=solo
 if(solo){el('online').textContent='Solo';el('nomes').textContent='Santos • SP'}
 ultimoBairro='';ultimoVeiculo='';ultimaRua='';ateBairro=ateVeiculo=ateRua=0
 inicioMedicao=0;escala3D=teto=1;subiuEm=-1e9
 if(leve)setTimeout(()=>aviso('O navegador está sem aceleração gráfica. Ative-a nas configurações do navegador para o jogo ficar rápido.'),2500)
 rodando=true;anterior=performance.now()
 animacao=requestAnimationFrame(passo)
}
function finalizar(motivo){
 el('cancelar').hidden=true
 el('capa').hidden=el('carregandoCidade').hidden=true
 soltarToques();rodando=false;cancelAnimationFrame(animacao);sincronizarFala(-1,0);vozesMac.length=0
 if(document.pointerLockElement===canvas)document.exitPointerLock()
 rede?.fechar();rede=null;ws=null;desligar();for(const n of pares.keys())limparPar(n)
 participantes=[];ativos=[];audio?.close();audio=worklet=null
 pressionadas.clear();fila.clear();ctx.clearRect(0,0,1280,720)
 el('inicio').hidden=false;el('sala').hidden=true
 el('criar').disabled=el('iniciar').disabled=el('solo').disabled=carregando=false
 el('menuPrincipal').disabled=false
 el('erro').textContent=motivo||'Sala desconectada. Tente entrar novamente.'
}
function ativarSom(){
 if(!audio){
 try{
  audio=new AudioContext()
  motor=audio.createOscillator();motor.type='triangle';volume=audio.createGain();volume.gain.value=0
  sirene=audio.createOscillator();ganhoSirene=audio.createGain();ganhoSirene.gain.value=0
  sirene.connect(ganhoSirene).connect(audio.destination);sirene.start()
  motor.connect(volume).connect(audio.destination);motor.start()
 }catch{audio=null}
 }
 if(audio?.state==='suspended')audio.resume().catch(()=>{})
}
for(const evento of ['pointerdown','keydown'])window.addEventListener(evento,()=>{
 if(rodando)ativarSom()
},{capture:true})
async function entrar(solo,criar=false,salva=''){
 if(carregando||rodando)return
 carregando=el('criar').disabled=el('iniciar').disabled=el('solo').disabled=true
 el('menuPrincipal').disabled=true
 el('erro').textContent='Carregando a cidade em 3D…'
 el('carregandoCidade').className=''
 el('carregandoCidade').textContent='Carregando a cidade…'
 if(!solo)ativarSom()
 try{
  await preparar()
  jogo._sessao()
  if(solo){
   const voltou=salva&&jogo.cwrap('restaurar','number',['string'])(salva)
   marcaSalva='';proximoSalvo=0
   exibir(true)
   if(salva&&!voltou)aviso('A partida salva não pôde ser lida. Começamos uma nova.')
   return
  }
  apelido=el('nome').value
 aparencia=Number(el('aparencia').value)
  el('erro').textContent='Conectando à sala…'
  const codigo=el('pin').value.trim()
  if(criar||codigoValido.test(codigo))return await abrirP2P(criar,codigo)
  if(!/^\d{6}$/.test(codigo))return finalizar('Confira o código do convite.')
  const url=window.SANTOS_SERVIDOR||((location.protocol==='https:'?'wss://':'ws://')+location.host+'/jogar')
  const socket=new WebSocket(url);ws=socket;ws.binaryType='arraybuffer'
  ws.onopen=()=>enviar(el('pin').value+' '+apelido)
  ws.onmessage=({data})=>{
   if(typeof data!=='string')return tocar(new Uint8Array(data))
   if(data.startsWith('{')){
    const evento=JSON.parse(data)
    if(evento.rtc)sinalizar(evento.de,evento.rtc)
    else lista(evento)
    return
   }
   if(!pacote(data))return socket.close(4004,'Dados incompatíveis com a sala.')
   if(!rodando&&data.includes('SPAWN '))exibir(false)
  }
  ws.onclose=e=>finalizar(e.reason)
 }catch(e){finalizar(e.message||'Erro ao iniciar o motor WebGL.')}
}
el('entrar').onsubmit=e=>{e.preventDefault();entrar(false)}
el('cancelar').onclick=()=>finalizar('Conexão cancelada.')
el('criar').onclick=()=>{if(el('nome').reportValidity())entrar(false,true)}
el('convite').onclick=async()=>{
 const link=new URL(location.href);link.hash='sala='+rede.codigo
 try{await navigator.clipboard.writeText(link.href);aviso('Link de convite copiado')}
 catch{prompt('Copie o convite',link.href)}
}
// Quem volta do multiplayer continua a partida salva em vez de apagá-la.
el('solo').onclick=()=>entrar(true,false,partidaSalva())
el('sair').onclick=()=>{
 if(ws){desligar();ws.close(1000,'Você saiu da sala.')}
 else {
  salvarPartida(true)
  if(document.fullscreenElement)document.exitFullscreen()
  finalizar('O microfone começa desligado.')
 }
}
el('tela').onclick=()=>document.fullscreenElement?document.exitFullscreen():el('sala').requestFullscreen?.()
const codigos={Atirar:7,F8:8,Tab:9,z:17,Enter:13,Shift:16,Escape:27,Space:32,ArrowUp:119,ArrowDown:115,ArrowLeft:97,ArrowRight:100}
function tecla(k,on){
 if(!rodando||on===pressionadas.has(k))return
 if(on)pressionadas.add(k);else pressionadas.delete(k)
 jogo._tecla(codigos[k]??k.charCodeAt(0),Number(on))
}
function teclado(e){
 // Ctrl fica com o navegador. Agachar usa Z, para Ctrl+W não fechar a aba durante o jogo.
 if(!rodando||e.metaKey||e.altKey||(e.ctrlKey&&e.type==='keydown'))return
 if(e.type==='keydown'&&e.code==='KeyT'&&!e.repeat&&!el('voz').hidden){e.preventDefault();el('voz').click();return}
 if(['Minus','Equal','NumpadAdd','NumpadSubtract'].includes(e.code)&&!e.ctrlKey){
  if(e.type==='keydown'){
   sens=Math.max(5,Math.min(150,sens+(['Minus','NumpadSubtract'].includes(e.code)?-5:5)))
   jogo._ajustar(sens);aviso('Mouse '+sens+'%')
   try{localStorage.setItem('santos-sens',sens)}catch{}
  }
  return
 }
 if(e.key==='F3'||e.key==='F4'){
  e.preventDefault()
  if(e.type==='keydown'&&!e.repeat){if(e.key==='F3')painelDesempenho.alternar();else aviso(painelDesempenho.gravar())}
  return
 }
 const k=e.code==='Space'?'Space':e.key.length===1?e.key.toLowerCase():e.key
 if(!/^(?:[a-z0124567]|Arrow(Up|Down|Left|Right)|Shift|Enter|Escape|Space|Tab|F8)$/.test(k))return
 e.preventDefault();tecla(k,e.type==='keydown')
}
window.addEventListener('keydown',teclado)
window.addEventListener('keyup',teclado)
window.addEventListener('blur',()=>{soltarToques();for(const k of pressionadas)tecla(k,false)})
window.addEventListener('pagehide',()=>{salvarPartida(true);desligar();rede?.fechar();ws?.close()})
canvas.oncontextmenu=e=>e.preventDefault()
const arrastos=new Map()
function pulsar(k){tecla(k,true);tecla(k,false)}
el('voltar').onclick=()=>pulsar('Escape')
canvas.onpointerdown=e=>{
 if(!rodando)return
 const r=el('hud').getBoundingClientRect()
 if(pausado)return pulsar('Escape')
 if(cena)return pulsar('Space')
 if(telefone)return jogo._apontar((e.clientX-r.left)*1280/r.width,(e.clientY-r.top)*720/r.height)
 if(emMapa)return pulsar('Escape')
 if(e.pointerType==='touch'){
  if(!arrastos.size){arrastos.set(e.pointerId,[e.clientX,e.clientY]);canvas.setPointerCapture(e.pointerId)}
  return
 }
 if(e.button===0&&document.pointerLockElement!==canvas){
  canvas.requestPointerLock?.()?.catch(()=>aviso('Arraste com o botão direito para olhar'))
 }else if(e.button===0&&arma)tecla('Atirar',true)
 else if(e.button===0)pulsar('5')
}
canvas.onpointerup=e=>{if(arrastos.delete(e.pointerId))jogo._orbitar(0);if(e.pointerType!=='touch'&&e.button===0)tecla('Atirar',false)}
canvas.onlostpointercapture=canvas.onpointercancel=e=>{
 if(arrastos.delete(e.pointerId))jogo._orbitar(0)
}
canvas.onpointermove=e=>{
 if(!rodando||emMapa||telefone||pausado||cena)return
 const ant=arrastos.get(e.pointerId)
 if(ant){
  if(['carro','passageiro'].includes(modoAtual)){if(e.clientX!==ant[0])jogo._orbitar(e.clientX-ant[0])}
  else jogo._mirar((e.clientX-ant[0])*3,(e.clientY-ant[1])*3)
  arrastos.set(e.pointerId,[e.clientX,e.clientY])
 }else if(document.pointerLockElement===canvas||(e.buttons&2))jogo._mirar(e.movementX,e.movementY)
}
let analogicoToque=[0,0]
// Zera perto do centro, sai do zero sem degrau e chega a 1 no fim do curso.
function folgaCircular(x,y,folga){
 const l=Math.hypot(x,y)
 if(l<folga)return [0,0]
 const f=Math.min(1,(l-folga)/(.96-folga))/l
 return [x*f,y*f]
}
// O direcional nasce sob o polegar. Além da borda, corre. Solto no ícone de
// cima, continua correndo para a frente até o próximo toque.
const stick=el('joystick'),base=el('base'),nub=el('analog'),sticks=new Map()
function moverStick(e){
 const [cx,cy]=sticks.get(e.pointerId),raio=base.offsetWidth/2,lim=raio*.7
 const dx=e.clientX-cx,dy=e.clientY-cy,mag=Math.hypot(dx,dy),f=Math.min(1,lim/(mag||1))
 nub.style.transform=`translate(${dx*f}px,${dy*f}px)`
 analogicoToque=folgaCircular(dx/lim,dy/lim,.15)
 const correndo=mag>raio*1.15
 base.classList.toggle('correndo',correndo)
 base.classList.toggle('trava',-dy>raio*1.35&&Math.abs(dx)<-dy*.5)
 tecla('Shift',correndo)
}
stick.onpointerdown=e=>{
 e.preventDefault()
 if(sticks.size)return
 pararStick()
 const r=stick.getBoundingClientRect(),raio=base.offsetWidth/2
 const cx=Math.max(r.left+raio*.6,e.clientX),cy=Math.min(r.bottom-raio*.6,e.clientY)
 base.style.transform=`translate(${cx-r.left-base.offsetLeft-raio}px,${cy-r.top-base.offsetTop-raio}px)`
 base.classList.add('ativo')
 sticks.set(e.pointerId,[cx,cy]);stick.setPointerCapture(e.pointerId);moverStick(e)
}
stick.onpointermove=e=>{if(sticks.has(e.pointerId))moverStick(e)}
function pararStick(){
 if(base.classList.contains('correndo')||base.classList.contains('travado'))tecla('Shift',false)
 base.className='';base.style.transform=nub.style.transform='';analogicoToque=[0,0]
}
function liberarStick({pointerId}){
 if(!sticks.delete(pointerId))return
 const travar=base.classList.contains('trava')
 pararStick()
 if(!travar)return
 base.classList.add('travado')
 nub.style.transform=`translateY(${-base.offsetWidth*.35}px)`
 analogicoToque=[0,-1];tecla('Shift',true)
}
stick.onpointerup=liberarStick
// Um toque interrompido pelo sistema nunca trava a corrida.
stick.onpointercancel=stick.onlostpointercapture=e=>{base.classList.remove('trava');liberarStick(e)}
// Volante: a ponta vira tudo e o meio do caminho vira menos.
const volante=el('volante'),manopla=el('manopla')
let dedoVolante=null
function moverVolante(e){
 const r=volante.getBoundingClientRect(),curso=r.width*.32
 const x=Math.max(-1,Math.min(1,(e.clientX-r.left-r.width/2)/curso))
 manopla.style.transform=`translateX(${x*curso}px)`
 analogicoToque=folgaCircular(x,0,.1)
}
volante.onpointerdown=e=>{
 e.preventDefault()
 if(dedoVolante!==null)return
 dedoVolante=e.pointerId;volante.setPointerCapture(e.pointerId);volante.classList.add('ativo');moverVolante(e)
}
volante.onpointermove=e=>{if(e.pointerId===dedoVolante)moverVolante(e)}
function soltarVolante(){
 if(dedoVolante===null)return
 dedoVolante=null;analogicoToque=[0,0];manopla.style.transform='';volante.classList.remove('ativo')
}
volante.onpointerup=volante.onpointercancel=volante.onlostpointercapture=e=>{if(e.pointerId===dedoVolante)soltarVolante()}
canvas.addEventListener('webglcontextlost',()=>{
 try{salvarPartida(true)}catch{}
 recuperar('Contexto gráfico perdido')
})
let modoAtual=''
const botoes=new Map()
function soltarBotao({pointerId}){
 const b=botoes.get(pointerId)
 if(!b)return
 botoes.delete(pointerId)
 b.el.classList.remove('pressionado')
 // Os dois botões de atirar usam a mesma tecla.
 if(![...botoes.values()].some(o=>o.key===b.key))tecla(b.key,false)
}
// Abaixar e Sprint ligam num toque e desligam no outro, para liberar o polegar.
const travados=new Set()
function destravar(b){travados.delete(b);b.classList.remove('pressionado');tecla(b.dataset.key,false)}
function soltarToques(){
 for(const pointerId of botoes.keys())soltarBotao({pointerId})
 for(const b of travados)destravar(b)
 sticks.clear();pararStick();soltarVolante()
 if(arrastos.size)jogo._orbitar(0)
 arrastos.clear()
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){salvarPartida(true);soltarToques()}else{anterior=performance.now();inicioMedicao=0}}) // O tempo escondido não entra no jogo nem na medição.
for(const b of document.querySelectorAll('[data-key]')){
 b.onpointerdown=e=>{
  e.preventDefault()
  if(travados.has(b))return destravar(b)
  if(b.classList.contains('pressionado'))return
  b.classList.add('pressionado')
  if('trava' in b.dataset){travados.add(b);tecla(b.dataset.key,true);return}
  b.setPointerCapture(e.pointerId)
  botoes.set(e.pointerId,{el:b,key:b.dataset.key,x:e.clientX,y:e.clientY})
  tecla(b.dataset.key,true)
 }
 // Arrastar o dedo que atira também mira.
 b.onpointermove=e=>{
  const t=botoes.get(e.pointerId)
  if(t?.key!=='Atirar')return
  jogo._mirar((e.clientX-t.x)*3,(e.clientY-t.y)*3);t.x=e.clientX;t.y=e.clientY
 }
 b.onpointerup=b.onpointercancel=b.onlostpointercapture=soltarBotao
}


const codigoConvite=new URLSearchParams(location.hash.slice(1)).get('sala')
if(codigoValido.test(codigoConvite)){
 el('pin').value=codigoConvite
 finalizar('Convite recebido. Escolha seu apelido para entrar.')
 history.replaceState(null,'',location.pathname+location.search)
}

// O cartaz é estático. O primeiro quadro 3D só é solicitado ao iniciar a partida.
const botoesMenu=[...el('opcoes').querySelectorAll('button')]
let indiceMenu=1,apagarSalva=false
function destacar(i){
 indiceMenu=i
 botoesMenu.forEach((b,j)=>b.classList.toggle('ativo',j===i))
}
function prepararContinuar(){
 const existe=!!partidaSalva()
 el('continuar').hidden=!existe;el('cartaz').classList.toggle('salva',existe)
 apagarSalva=false;el('novo').firstElementChild.textContent='Novo jogo'
 destacar(existe?0:1)
}
function mostrarMenu(){
 if(carregando)return
 mostrarSensibilidade();prepararContinuar()
 el('inicio').hidden=true
 el('capa').hidden=false
 botoesMenu[indiceMenu].focus({preventScroll:true})
}
for(const [i,b] of botoesMenu.entries()){
 b.onpointerenter=b.onfocus=()=>destacar(i)
 if(b.dataset.pagina)b.onclick=()=>{
  for(const pagina of el('detalhe').querySelectorAll('section'))pagina.hidden=pagina.id!==b.dataset.pagina
  el('detalhe').showModal()
  el('detalhe').scrollTop=0
 }
}
el('continuar').onclick=()=>{
 if(carregando)return
 el('carregandoCidade').hidden=false
 entrar(true,false,partidaSalva())
}
el('novo').onclick=()=>{
 if(carregando)return
 // A partida nova substitui a salva. O segundo clique confirma.
 if(partidaSalva()&&!apagarSalva){
  apagarSalva=true;el('novo').firstElementChild.textContent='Apagar a salva?'
  return
 }
 el('carregandoCidade').hidden=false
 entrar(true)
}
el('multi').onclick=()=>{
 finalizar('O microfone começa desligado.')
 el('nome').focus()
}
el('menuPrincipal').onclick=mostrarMenu
el('fechar').onclick=()=>el('detalhe').close()
el('detalhe').onclose=()=>botoesMenu[indiceMenu].focus()
function mostrarSensibilidade(){
 el('mira').value=sens
 el('percentual').textContent=sens+'%'
}
el('mira').oninput=()=>{
 sens=Number(el('mira').value)
 mostrarSensibilidade()
 jogo?._ajustar(sens)
 try{localStorage.setItem('santos-sens',sens)}catch{}
}
el('padrao').onclick=()=>{el('mira').value=50;el('mira').oninput()}
mostrarSensibilidade()
el('bordas').value=bordas
el('bordas').onchange=()=>{
 bordas=Number(el('bordas').value)
 if(!leve)jogo?._suavizar(bordas)
 try{localStorage.setItem('grb-bordas',bordas)}catch{}
}
el('perfil').value=perfil;el('automatico').checked=automatico
el('perfil').onchange=()=>{
 perfil=Number(el('perfil').value);escala3D=teto=1;fpsAntes=0;alivioInutil=false
 jogo?._perfilGrafico(perfil,toque.matches?256:512)
 try{localStorage.setItem('grb-perfil',perfil)}catch{}
}
el('vidaCidade').checked=vidaCidade;el('chuvaCidade').checked=chuvaCidade
el('vidaCidade').onchange=el('chuvaCidade').onchange=()=>{
 vidaCidade=el('vidaCidade').checked;chuvaCidade=el('chuvaCidade').checked
 jogo?._efeitosCidade(vidaCidade,chuvaCidade)
 try{localStorage.setItem('grb-vida',vidaCidade?1:0);localStorage.setItem('grb-chuva',chuvaCidade?1:0)}catch{}
}
el('automatico').onchange=()=>{
 automatico=el('automatico').checked;escala3D=teto=1;fpsAntes=0;alivioInutil=false
 try{localStorage.setItem('grb-automatico',automatico?1:0)}catch{}
}
window.addEventListener('keydown',e=>{
 if(rodando||carregando||el('detalhe').open||e.altKey||e.metaKey||e.ctrlKey)return
 if(!el('inicio').hidden){
  if(e.key==='Escape')mostrarMenu()
  return
 }
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  e.preventDefault()
  const passoMenu=e.key==='ArrowDown'?1:-1
  let proximo=indiceMenu
  do proximo=(proximo+passoMenu+botoesMenu.length)%botoesMenu.length
  while(botoesMenu[proximo].hidden)
  botoesMenu[proximo].focus()
 }else if(e.key==='Enter'||e.key===' '){
  e.preventDefault()
  if(!e.repeat)botoesMenu[indiceMenu].click()
 }
})
if(!codigoValido.test(codigoConvite))prepararContinuar()
try{
 const parou=sessionStorage.getItem(chaveRecuperar)
 sessionStorage.removeItem(chaveRecuperar)
 if(parou&&!el('capa').hidden){
  el('carregandoCidade').textContent=parou==='sala'?'O jogo parou por um erro. Entre na sala novamente.':
   partidaSalva()?'O jogo parou por um erro. Continue da última partida salva.':'O jogo parou por um erro. Comece um novo jogo.'
  el('carregandoCidade').className='aviso'
  el('carregandoCidade').hidden=false
 }
}catch{}
if(testeMapa){
 const rumo=Number(new URLSearchParams(location.search).get('rumo'))||0
 entrar(true,false,`GRB 1 0 0 0 600 0 5 ${new URLSearchParams(location.search).has('noite')?705:10} ${testeMapa[1]} ${testeMapa[2]} ${rumo} 100`).then(()=>{
  if(!testeMonumento||!rodando)return
  compararMonumento()
  // O que muda no editor aparece aqui na hora.
  addEventListener('storage',e=>{if(e.key==='grb-mapa'&&rodando)compararMonumento()})
  addEventListener('keydown',e=>{if(!/^[,.]$/.test(e.key)||!rodando)return;const l=[...el('versoesMonumento').children],i=l.findIndex(b=>b.getAttribute('aria-pressed')==='true');l[(i+(e.key==='.'?1:l.length-1))%l.length]?.click()})
 })
}
