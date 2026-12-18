'use strict'
const el=id=>document.getElementById(id)
const canvas=el('jogo'),ctx=el('hud').getContext('2d')
let ws,audio,motor,volume,voz,stream,fonte,worklet,ouvindo=true,carregando=false,versao=0
const fila=new Map(), pressionadas=new Set()
function enviar(msg){if(ws?.readyState===1)ws.send(msg)}
let relogio
function aviso(texto){
 el('aviso').textContent=texto
 clearTimeout(relogio)
 relogio=setTimeout(()=>el('aviso').textContent='',4300)
}
function desligar(){
 versao++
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
 if(!window.isSecureContext||!navigator.mediaDevices||!audio?.audioWorklet)
  return aviso('Use HTTPS ou localhost para ativar o microfone.')
 const pedido=++versao
 el('voz').disabled=true
 try{
  await audio.resume()
  worklet??=audio.audioWorklet.addModule('mic.js')
  await worklet
  if(pedido!==versao)return
  const mic=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
  if(pedido!==versao){mic.getTracks().forEach(t=>t.stop());return}
  stream=mic
  stream.getAudioTracks()[0].onended=desligar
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
 ouvindo=!ouvindo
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
function efeitos(f,tiro){
 if(!audio)return
 const t=audio.currentTime
 motor.frequency.setTargetAtTime(f||42,t,.06)
 volume.gain.setTargetAtTime(f ? .034 : 0,t,.03)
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
const mapa=new Image();mapa.src='dados/mapa.png'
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
let emMapa=false
function painel(dados){
 const [info,bairro,rua,msg,...outros]=dados.split('\n')
 const v=info.split(' ')
 const [x,y,a,speed,car,hp,score,goal,time,dist,map,pause,hide,gun,mun,mute,shot,hit,reload,bx,by]=v.map(Number)
 emMapa=!!map
 efeitos(car&&!mute&&!pause&&!map&&hp?42+Math.abs(speed)*3.6:0,shot)
 ctx.clearRect(0,0,1280,720)
 if(hide&&!pause&&!map&&hp)return
 if(hit>0){ctx.fillStyle='rgba(255,40,10,.22)';ctx.fillRect(0,0,1280,720)}
 if(map){ctx.fillStyle=fundo;ctx.fillRect(0,0,1280,720);caixa(427,20,426,680)}
 const mx=map?640:132,my=map?360:578,k=map ? .079 : .57
 const ox=mx-(map?2450:x)*k,oy=my-(map?4050:y)*k
 ctx.save();ctx.beginPath()
 if(map)ctx.rect(443,40,394,640)
 else ctx.arc(mx,my,100,0,2*Math.PI)
 ctx.clip();ctx.fillStyle='#18445a';ctx.fillRect(0,0,1280,720)
 if(mapa.naturalWidth)ctx.drawImage(mapa,ox,oy,mapa.width*2*k,mapa.height*2*k)
 ponto(ox+bx*k,oy+by*k,6,'#ffb240')
 ctx.translate(ox+x*k,oy+y*k);ctx.rotate(a)
 ctx.fillStyle=verde;ctx.strokeStyle='#10253c';ctx.lineWidth=3;ctx.beginPath()
 ctx.moveTo(15,0);ctx.lineTo(-10,-10);ctx.lineTo(-6,0);ctx.lineTo(-10,10);ctx.closePath();ctx.fill();ctx.stroke()
 ctx.restore()
 if(map){
  rotulo('Mapa de Santos',40,70,30,verde);rotulo('Toque em uma rua para ir até lá.',40,110)
  rotulo('Ônibus '+v[21]+(Number(v[22])?' · volta':' · ida'),40,178,22,'#ffc157')
  rotulo('B troca a linha · N inverte o sentido',40,214);rotulo('V visita o ônibus · M fecha o mapa',40,248)
  return
 }
 caixa(25,22,400,78);rotulo(bairro+'   /   SANTOS',44,52,16,verde);rotulo(rua,44,81,18)
 caixa(477,22,326,68);rotulo('Vida  '+hp+'     •     Eliminações  '+score,640,64,18,verde,'center')
 caixa(954,22,300,78);rotulo('CIRCUITO DA ORLA     '+goal+'/8',975,52,16,verde)
 rotulo(goal<8?'Próximo arco  '+Math.round(dist)+' m     '+Math.floor(time)+' s':'Concluído em '+time+' s',975,80)
 caixa(1050,580,202,105)
 rotulo(car?Math.round(Math.abs(speed)*3.6)+' km/h':gun?(reload?'Recarregando':mun+' tiros'):'A pé',1151,645,25,verde,'center')
 if(gun){ponto(640,360,4,'white');ponto(640,360,2,'#152339')}
 for(const linha of outros)if(linha){
  const [n,X,Y,vida]=linha.split(' ');caixa(X-74,Y-25,148,31);rotulo(n+' · '+vida,+X,Y-4,15,verde,'center')
 }
 if(msg){caixa(385,114,510,49);rotulo(msg,640,146,18,verde,'center')}
 if(pause||!hp){caixa(386,301,508,110);rotulo(!hp?'Voltando à orla…':'Pausa · Esc para continuar',640,366,26,verde,'center')}
}
let jogo,pacote,animacao,anterior=0,rodando=false
async function preparar(){
 if(jogo)return
 const m=await Santos3D({canvas})
 if(!m._iniciar())throw Error('Este aparelho precisa de WebGL 2 com aceleração gráfica.')
 jogo=m
 pacote=m.cwrap('receber','number',['string'])
}
function passo(tempo){
 if(!rodando)return
 const dt=Math.min(.1,(tempo-anterior)/1000);anterior=tempo
 const w=canvas.clientWidth||960
 const alvo=Math.min(1600,Math.max(640,Math.round(w* Math.min(devicePixelRatio,1.5)/16)*16))
 if(canvas.width!==alvo){canvas.width=alvo;canvas.height=alvo*9/16}
 const dados=jogo.UTF8ToString(jogo._quadro(dt,canvas.width,canvas.height))
 painel(dados)
 const saida=jogo.UTF8ToString(jogo._enviar())
 if(saida&&ws?.bufferedAmount<16384)enviar(saida)
 animacao=requestAnimationFrame(passo)
}
function exibir(solo){
 el('carga').hidden=true
 el('sair').textContent=solo?'Multiplayer':'Sair da sala'
 el('inicio').hidden=true;el('sala').hidden=false
 el('voz').hidden=el('ouvir').hidden=solo
 if(solo){el('online').textContent='Solo';el('nomes').textContent='Santos • SP'}
 rodando=true;anterior=performance.now()
 animacao=requestAnimationFrame(passo)
}
function finalizar(motivo){
 el('carga').hidden=true
 rodando=false;cancelAnimationFrame(animacao)
 ws=null;desligar();for(const n of pares.keys())limparPar(n)
 participantes=[];ativos=[];audio?.close();audio=worklet=null
 pressionadas.clear();fila.clear();ctx.clearRect(0,0,1280,720)
 el('inicio').hidden=false;el('sala').hidden=true
 el('iniciar').disabled=el('solo').disabled=carregando=false
 el('erro').textContent=motivo||'Sala desconectada. Tente entrar novamente.'
}
function ativarSom(){
 if(!audio){
 try{
  audio=new AudioContext()
  motor=audio.createOscillator();motor.type='triangle';volume=audio.createGain();volume.gain.value=0
  motor.connect(volume).connect(audio.destination);motor.start()
 }catch{audio=null}
 }
 if(audio?.state==='suspended')audio.resume().catch(()=>{})
}
for(const evento of ['pointerdown','keydown'])window.addEventListener(evento,()=>{
 if(rodando)ativarSom()
},{capture:true})
async function entrar(solo){
 if(carregando||rodando)return
 carregando=el('iniciar').disabled=el('solo').disabled=true
 el('erro').textContent='Carregando a cidade em 3D…'
 if(!solo)ativarSom()
 try{
  await preparar()
  jogo._sessao()
  if(solo)return exibir(true)
  apelido=el('nome').value
  el('erro').textContent='Conectando à sala…'
  if(!window.SANTOS_SERVIDOR&&location.hostname.endsWith('.github.io'))
   return finalizar('Esta cópia ainda não tem servidor multiplayer. Use Explorar sozinho.')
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
el('solo').onclick=()=>entrar(true)
el('sair').onclick=()=>{
 if(ws){desligar();ws.close(1000,'Você saiu da sala.')}
 else {
  if(document.fullscreenElement)document.exitFullscreen()
  finalizar('O microfone começa desligado.')
 }
}
el('tela').onclick=()=>document.fullscreenElement?document.exitFullscreen():el('sala').requestFullscreen?.()
const codigos={Enter:13,Shift:16,Escape:27,Space:32,ArrowUp:119,ArrowDown:115,ArrowLeft:97,ArrowRight:100}
function tecla(k,on){
 if(!rodando||on===pressionadas.has(k))return
 if(on)pressionadas.add(k);else pressionadas.delete(k)
 jogo._tecla(codigos[k]??k.charCodeAt(0),Number(on))
}
function teclado(e){
 if(!rodando||e.ctrlKey||e.metaKey||e.altKey)return
 const k=e.code==='Space'?'Space':e.key.length===1?e.key.toLowerCase():e.key
 if(!/^(?:[a-z012]|Arrow(Up|Down|Left|Right)|Shift|Enter|Escape|Space)$/.test(k))return
 e.preventDefault();tecla(k,e.type==='keydown')
}
window.addEventListener('keydown',teclado)
window.addEventListener('keyup',teclado)
window.addEventListener('blur',()=>{for(const k of pressionadas)tecla(k,false)})
window.addEventListener('pagehide',()=>{desligar();ws?.close()})
canvas.oncontextmenu=e=>e.preventDefault()
canvas.onpointerdown=e=>{
 if(e.button!==0||!rodando)return
 const r=canvas.getBoundingClientRect()
 if(emMapa)return jogo._apontar((e.clientX-r.left)*1280/r.width,(e.clientY-r.top)*720/r.height)
 canvas.setPointerCapture(e.pointerId);tecla('Space',true)
}
canvas.onlostpointercapture=()=>tecla('Space',false)
canvas.onpointermove=e=>{if(rodando&&!emMapa&&(e.buttons&2))jogo._apontar(e.movementX,0)}
canvas.addEventListener('webglcontextlost',()=>location.reload())
for(const b of document.querySelectorAll('[data-key]')){
 b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);tecla(b.dataset.key,true)}
 b.onlostpointercapture=()=>tecla(b.dataset.key,false)
}

// Inicia a exploração local sem abrir conexão com a sala ou pedir microfone.
entrar(true)
