'use strict'
const el=id=>document.getElementById(id)
const canvas=el('jogo'),ctx=el('hud').getContext('2d')
let ws,audio,motor,volume,voz,stream,fonte,worklet,ouvindo=true,carregando=false,versao=0
const fila=new Map(), pressionadas=new Set()
function enviar(msg){if(ws?.readyState===1)ws.send(msg)}
let relogio
const medirDesempenho=new URLSearchParams(location.search).has('desempenho')
// Ajusta só a cena 3D. HUD, toque e física mantêm suas coordenadas.
const resolucaoFixa=new URLSearchParams(location.search).has('resolucaoFixa')
let escala3D=1,inicioMedicao=0,quadrosMedidos=0,lentas=0,rapidas=0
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
 if(resolucaoFixa||pausado||emMapa){lentas=rapidas=0;return}
 lentas=fps<32?lentas+1:0
 rapidas=fps>52?rapidas+1:0
 if(lentas>=2||rapidas>=5){
  escala3D=Math.max(.7,Math.min(1,escala3D+(lentas>=2?-.1:.1)))
  lentas=rapidas=0
 }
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
let sirene,ganhoSirene
function efeitos(f,tiro,alarme){
 if(!audio)return
 const t=audio.currentTime
 if(alarme)sirene.frequency.setTargetAtTime(880+260*Math.sin(t*3.8),t,.025)
 ganhoSirene.gain.setTargetAtTime(alarme ? .05 : 0,t,.015)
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
 ['E aí, Margull! Pega esse MacLixo e leva lá','pra aquele playsson safado.'],
 ['E o que ele pediu?'],
 ['Ele pediu um BigMac e umas batatinha.','E eu dei até uma cuspida de presente!'],
 ['Pô, mas o cara pediu sem molho!'],
 ['É, mas eu não pude me conter!']
]
const convite=[
 ["Você sai às quatro, né?", "Bora pro Cine Arte mais tarde?"],
 ["Saio às quatro. Mas e aí, qual é o filme", "que tá passando lá?"],
 ["Dependendo do que for, topo até se eu tiver", "que contar moeda pra pagar a meia."],
 ["Ih, nem vi direito... mas acho que tá passando", "Mocambinho, o Filme."],
 ["Mocambinho? Sério isso? Que ótima desculpa", "pra gente não olhar pra tela. Fechado."],
 ["Às 16h20 na praça — mas antes a gente fuma", "um baseado pra entrar no clima."],
 ["Se depender de mim, a gente nem lembra", "que o filme começou."]
]
const vozesMac=[]
let vozMac,indiceMac=-1,tempoMac=0
async function carregarFalas(inicio){
 const contexto=audio
 for(let i=inicio;i<inicio+5&&contexto===audio;i++){
  try{
   const resposta=await fetch('dados/mac-'+i+'.wav?v=11')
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
 rotulo(margull?'MARGULL':'ATENDENTE  •  MACLIXO',249,574,17,margull?verde:'#ffce52')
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
 ctx.font='italic 900 33px system-ui';ctx.fillText('iFuck',30,85)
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
 rotulo(ativo?(retirado?'EM ENTREGA':'EM RETIRADA'):'NOVO PEDIDO',29,349,13,vermelho)
 rotulo('#'+(1001+total),275,349,14,cinza,'right')
 rotulo(mac?'MacLixo':ativo&&retirado?'Até o cliente':'Até a retirada',29,383,20,escuro)
 rotulo(Math.ceil(dist)+' m',275,382,17,escuro,'right')
 rotulo(mac?'Othon Feliciano × Av. Anna Costa':ativo&&retirado?'Entregue a pé ao cliente':ativo?'Siga o marcador vermelho':'Aceite para iniciar a retirada',29,409,14,cinza)
 retangulo(29,432,246,1,0,'#e4dde1');ponto(40,468,10,'#13835f');rotulo('✓',40,473,13,'white','center')
 rotulo('Entregas concluídas',59,473,15,escuro);rotulo(total,270,474,19,escuro,'right')
 retangulo(24,515,256,54,17,vermelho)
 rotulo(ativo?(mac?'Receber pacote':retirado?'Confirmar entrega':'Confirmar retirada'):'Aceitar pedido',152,548,18,'white','center')
 rotulo('L   Confirmar      Tab   Guardar',152,593,13,cinza,'center')
 retangulo(106,606,92,5,3,escuro);ctx.restore()
}
let telefone=false,cena=false,pausado=false,arma=false,sens=50
try{sens=Number(localStorage.getItem('santos-sens'))||50}catch{}

let marcando=false
let emMapa=false
function painel(dados){
 const [info,bairro,rua,msg,...outros]=dados.split('\n')
 const v=info.split(' ')
 const [x,y,a,speed,car,hp,score,goal,time,dist,map,pause,hide,gun,mun,mute,shot,hit,reload,bx,by]=v.map(Number)
 posicaoJogador={x,y}
 carregarEntorno(x,y)
 const [bike,servico,fone,topo,ativo,retirado,total,tx,ty,fala,offset,balcao]=v.slice(23,35).map(Number)
 const bus=v[35],porta=+v[36],linha=v[37],pertoBike=+v[38],ocupado=+v[39],online=+v[42],carona=+(v[43]||-1),caronaPerto=+(v[44]||-1)
 const cenaTipo=Number(v[45]||0)
 if(audio&&servico&&ativo&&!retirado&&Math.hypot(x-tx,y-ty)<140){
  const inicio=total===1?5:0
  if(vozesMac[inicio]===undefined){vozesMac[inicio]=null;carregarFalas(inicio)}
 }
 const [marcar,mxObjeto,myObjeto,mzObjeto,rumo]=v.slice(46,51).map(Number)
 if(marcando!==!!marcar){
  marcando=!!marcar
  for(const b of document.querySelectorAll('.atalhos [data-key]')){
   const k=b.dataset.key
   if(k==='k')b.textContent=marcando?'Voltar':'Marcar'
   else if(k!=='c')b.hidden=marcando?!['q','e'].includes(k):['q','e'].includes(k)
  }
 }
 const entregando=Number(v[52])>0
 const tipoBike=Number(v[54]||0),acaoBike=Number(v[55]||0)
 emMapa=!!map;telefone=!!fone;cena=fala>=0||entregando;pausado=!!pause;arma=!!gun
 // Dirigir e apertar teclas de movimento não deve soltar a captura do mouse.
 if((marcando||telefone||emMapa||cena||pause)&&document.pointerLockElement===canvas)document.exitPointerLock()
 const mobile=toque.matches,menu=telefone||emMapa||cena||!!pause
 const veiculo=!marcando&&!!(car||bike),passageiro=carona>=0||bus!=='-'
 const [nivel,vista,busca,restante,detida,alarme]=v.slice(57,63).map(Number)
 const ft=Number(v[56]),botaoFT=el('viatura')
 botaoFT.hidden=!!(marcando||online||passageiro||cena||(nivel&&ft<0))
 botaoFT.dataset.key=ft>=0?'4':'3'
 const rotuloFT=['Viatura','Giroflex','Sirene','Desligar'][ft+1]
 if(botaoFT.textContent!==rotuloFT)botaoFT.textContent=rotuloFT
 const modo=menu?'menu':marcando?'marcar':passageiro?'passageiro':car?'carro':bike?'bike':'pe'
 if(modo!==modoAtual){soltarToques();modoAtual=modo}
 el('hud').classList.toggle('menu',menu)
 el('toque').hidden=menu
 el('toque').classList.toggle('veiculo',veiculo)
 el('direcao').hidden=el('pedais').hidden=!veiculo
 el('joystick').hidden=veiculo||passageiro
 el('mobile-brake').ariaLabel='Frear e dar ré'
 el('mobile-enter').textContent=marcando?'Copiar':carona>=0||car?'Sair':bike?'Descer':bus!=='-'?(porta?'Descer':'Parada'):caronaPerto>=0?'Carona':acaoBike>=4||ocupado===2?'Roubar':acaoBike>0?'Montar':'Entrar'
 el('mobile-run').hidden=!marcando&&!!(car||passageiro)
 el('mobile-run').textContent=marcando?'Preciso':bike?'Sprint':'Correr'
 el('mobile-action').hidden=marcando||!!bike||passageiro
 el('mobile-action').dataset.key=arma?'Atirar':'Space'
 el('mobile-action').textContent=arma?'Atirar':car?'Freio':'Pular'
 el('soco').hidden=el('chute').hidden=modo!=='pe'||arma||!!online
 el('agachar').hidden=el('equipar').hidden=modo!=='pe'
 el('equipar').dataset.key='7'
 el('equipar').textContent=!gun?'Arma':gun===6?'Guardar':'Trocar'
 el('recarregar').hidden=!arma||modo!=='pe'
 for(const k of ['Tab','l'])document.querySelector('[data-key="'+k+'"]').hidden=marcando||!servico
 el('voltar').hidden=!(emMapa||pause||telefone)
 if(emMapa&&!regiao.src)regiao.src='dados/regiao.png'
 sincronizarFala(mute||pause||fala<0?-1:fala+cenaTipo*falas.length,offset)
 const status=veiculo?Math.round(Math.abs(speed)*3.6)+' km/h':arma?(reload?'Recarregando':mun+' tiros'):bus!=='-'?'Linha '+bus:''
 const tarefa=servico&&ativo?(retirado?'Entrega':'Retirada')+' · '+Math.ceil(Math.hypot(tx-x,ty-y))+' m':''
 el('estado').textContent=marcando?'':[status,tarefa,online?'Vida '+hp:''].filter(Boolean).join('\n')
 efeitos(!marcando&&!mute&&!pause&&!map&&hp&&(car||(bike&&tipoBike===2))?(bike?68+Math.abs(speed)*4.2:42+Math.abs(speed)*3.6):0,shot,(ft===2||alarme)&&!marcando&&!mute&&!pause&&!map&&hp)
 ctx.clearRect(0,0,1280,720)
 if(marcando){
  caixa(331,24,618,81)
  rotulo('POSIÇÃO DO OBJETO',640,54,14,verde,'center')
  rotulo('X '+mxObjeto.toFixed(2)+'   Y '+myObjeto.toFixed(2)+'   Z '+mzObjeto.toFixed(2)+' m    •    Frente '+rumo.toFixed(1)+'°',640,84,18,'white','center')
  if(!matchMedia('(pointer:coarse)').matches){
   caixa(243,606,794,90)
   rotulo('WASD   Mover      Q / E   Girar      Shift   Ajuste fino      C   Vista',640,639,17,'white','center')
   rotulo('Enter   Copiar ponto          K   Voltar ao jogo',640,674,17,verde,'center')
  }
  return
 }
 if(entregando&&!pause){
  caixa(432,589,416,60);rotulo('CLIENTE   •   Valeu, Margull!',640,628,21,verde,'center');return
 }
 if(cena&&!pause){legenda(fala,cenaTipo,Number(v[53]));return}
 if(hide&&!pause&&!map&&!telefone&&hp)return

 if(map&&!regiao.naturalWidth){rotulo('Carregando mapa…',640,360,25,verde,'center');return}
 if(map&&regiao.naturalWidth)ctx.drawImage(regiao,0,0)
 const mx=map?780:132,my=map?360:578,k=map ? .0375 : .57
 const ox=mx-(map?centroMapaX:x)*k,oy=my-(map?centroMapaY:y)*k
 ctx.save()
 if(mobile&&!map){
  const w=canvas.clientWidth,h=canvas.clientHeight,r=Math.min(w*.11,h*.15,64)
  ctx.scale(1280/w,720/h);ctx.translate(r+14,r+(w/h<1.5?54:10));ctx.scale(r/100,r/100);ctx.translate(-mx,-my)
 }
 ctx.beginPath()
 if(map)ctx.rect(300,43,960,634)
 else ctx.arc(mx,my,100,0,2*Math.PI)
 ctx.clip()
 if(map)desenharLinha(v[21]+'/'+v[22],ox,oy,k)
 else {
  ctx.fillStyle='#18445a';ctx.fillRect(0,0,1280,720)
  miniMapa(ox,oy,k,mx,my,110,110)
 }
 const procurando=nivel&&!vista&&!map
 if(procurando){
  const [cx,cy,raio,distancia,abertura]=v.slice(63,68).map(Number)
  ctx.beginPath();ctx.arc(ox+cx*k,oy+cy*k,raio*k,0,2*Math.PI)
  ctx.fillStyle='#ffbb4829';ctx.fill();ctx.strokeStyle='#ffbb48c7';ctx.lineWidth=1.5;ctx.stroke()
  ponto(ox+cx*k,oy+cy*k,3,'#ffbb48')
  for(let i=68;i+3<v.length;i+=4)if(+v[i+3]){
   const px=ox+v[i]*k,py=oy+v[i+1]*k,a=+v[i+2]
   ctx.beginPath();ctx.moveTo(px,py);ctx.arc(px,py,distancia*k,a-abertura,a+abertura)
   ctx.closePath();ctx.fillStyle='#368bff63';ctx.fill();ctx.strokeStyle='#1d5bc4e6';ctx.lineWidth=1.4;ctx.stroke()
  }
 }
 for(let i=68;i+3<v.length;i+=4){
  const dx=Number(v[i])-x,dy=Number(v[i+1])-y
  const fator=map||!vista?k:Math.max(k,22/Math.max(.001,Math.hypot(dx,dy)))
  const px=ox+x*k+dx*fator,py=oy+y*k+dy*fator
  ponto(px,py,7,'white');ponto(px,py,5,+v[i+3]&&performance.now()%600<300?'#f34248':'#3384ff')
 }
 if(ativo&&servico){
  const f=map?1:Math.min(1,90/Math.max(1,k*Math.hypot(tx-x,ty-y)))
  const px=ox+(x+(tx-x)*f)*k,py=oy+(y+(ty-y)*f)*k
  ponto(px,py,10,'white');ponto(px,py,7,'#ee1439')
 }
 if(map)ponto(ox+bx*k,oy+by*k,8,'#0c1826')
 ponto(ox+bx*k,oy+by*k,6,'#ffb240')
 ctx.translate(ox+x*k,oy+y*k);ctx.rotate(a)
 ctx.fillStyle=verde;ctx.strokeStyle='#10253c';ctx.lineWidth=3;ctx.beginPath()
 ctx.moveTo(15,0);ctx.lineTo(-10,-10);ctx.lineTo(-6,0);ctx.lineTo(-10,10);ctx.closePath();ctx.fill();ctx.stroke()
 ctx.restore()
 if(map){
  caixa(800,644,450,27);rotulo('© colaboradores do OpenStreetMap • Google Open Buildings V3',1025,663,13,'white','center')
  rotulo('Linha '+v[21],30,424,21,'#ffbd50')
  rotulo(Number(v[22])?'Volta':'Ida',218,424,16,'white','center')
  return
 }
 if(nivel&&!telefone){
  ctx.save()
  if(mobile){
   const w=canvas.clientWidth,h=canvas.clientHeight
   ctx.scale(1280/w,720/h);ctx.translate(w/2,64);ctx.scale(.59,.59);ctx.translate(-640,-24)
  }
  caixa(486,22,308,77)
  for(let i=0;i<6;i++)rotulo('★',535+42*i,55,26,i<nivel?(vista||performance.now()%860<520?'#ffc34b':'#ad8250'):'#566276','center')
  const status=detida?'PRISÃO EM '+restante+' s':vista?'PERSEGUIÇÃO':'BUSCA • '+busca+' s'
  rotulo(status,640,84,17,detida?'#ff7777':'white','center')
  caixa(519,104,242,32)
  rotulo('Vida '+hp,536,126,15,'white')
  ctx.fillStyle='#405466';ctx.fillRect(621,116,122,8)
  ctx.fillStyle=hp<35?'#ff5959':verde;ctx.fillRect(621,116,1.22*hp,8)
  ctx.restore()
 }
 if(!mobile){
 caixa(25,22,400,78);rotulo(bairro+'   /   SANTOS',44,52,16,verde);rotulo(rua,44,81,18)
 if(online){caixa(477,22,326,68);rotulo('Vida  '+hp+'     •     Eliminações  '+score,640,64,18,verde,'center')}
 if(!telefone){
  if(servico){
   caixa(923,22,331,78)
   rotulo('Tab   iFuck   •   Entregas '+total,945,52,16,verde)
   const etapa=total<=1&&!retirado?'MacLixo':retirado?'Entregar':'Retirar'
   rotulo(ativo?'L   '+etapa+'   •   '+Math.ceil(Math.hypot(tx-x,ty-y))+' m':'L   Aceitar pedido',945,80)
  }
  caixa(1040,580,212,100)
  rotulo(bike?(tipoBike===2?'MOTO':tipoBike===1?'MOTO ELÉTRICA':'BIKE • iFuck'):car?'CARRO':bus!=='-'?'Linha '+bus:'A PÉ',1146,617,19,verde,'center')
  rotulo(car||bike?Math.round(Math.abs(speed)*3.6)+' km/h':bus!=='-'?(porta?'Portas abertas':+v[41]?'Parada solicitada':'Em viagem'):gun?(reload?'Recarregando':mun+' tiros'):'Enter   Interagir',1146,654,18,'white','center')
 }
 const dicasMont=['','Enter   Pedalar','Enter   Subir na moto elétrica','Enter   Subir na moto','Enter   Roubar bike','Enter   Roubar moto elétrica','Enter   Roubar moto']
 const nomeMont=tipoBike===2?'moto':tipoBike===1?'moto elétrica':'bicicleta'
 let dica=balcao?(bike?'Enter   Descer da '+nomeMont:'L   Receber o pacote da atendente'):bus!=='-'?(porta?'Enter   Desembarcar':'Enter   Pedir parada'):bike?(tipoBike?'W   Acelerar    A/D   Virar    Shift   Turbo    S   Frear / Ré    Enter   Descer':'W   Pedalar    Shift   Acelerar    S   Frear / Ré    Enter   Descer'):car?'WASD   Dirigir     Espaço   Frear     Enter   Sair':linha!=='-'?'Enter   Embarcar na linha '+linha:acaoBike>0?dicasMont[acaoBike]:ocupado===2?'Enter   Roubar viatura':ocupado?'Enter   Tomar carro':'WASD   Andar     Shift   Correr     Enter   Interagir'
 if(servico&&ativo&&retirado&&Math.hypot(tx-x,ty-y)<5)
  dica=bike?'Enter   Descer da '+nomeMont:Math.hypot(tx-x,ty-y)>2?'Aproxime-se do cliente':'L   Entregar o pacote ao cliente'
 else if(gun)dica='Clique   Atirar     X   Recarregar     7   Trocar     0   Guardar'
 caixa(310,640,618,44);rotulo(dica,619,668,16,'white','center')
 }
 if(topo<735&&servico)app(x,y,v)

 for(const linha of outros)if(linha){
  const [n,X,Y,vida]=linha.split(' ');caixa(X-74,Y-25,148,31);rotulo(n+' · '+vida,+X,Y-4,15,verde,'center')
 }
 if(msg){
  const avisoY=mobile&&nivel?495:114
  caixa(385,avisoY,510,49);rotulo(msg,640,avisoY+32,18,verde,'center')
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
 if(pause||!hp){caixa(386,301,508,110);rotulo(!hp?'Voltando à orla…':'Pausa · Esc para continuar',640,366,26,verde,'center')}
}
let jogo,pacote,animacao,anterior=0,rodando=false,aparencia=0
let posicaoJogador={x:0,y:0}
async function preparar(){
 if(jogo)return
 const m=await Santos3D({canvas,locateFile:nome=>nome+'?v=17.0'})
 if(!m._iniciar())throw Error('Este aparelho precisa de WebGL 2 com aceleração gráfica.')
 jogo=m;m._ajustar(sens)
 pacote=m.cwrap('receber','number',['string'])
}
function passo(tempo){
 if(!rodando)return
 if(consoleDev.open){anterior=tempo;animacao=requestAnimationFrame(passo);return}
 medirQuadro(tempo,tempo-anterior)
 const dt=Math.min(.1,(tempo-anterior)/1000);anterior=tempo
 const w=canvas.clientWidth||960
 const base=Math.min(1600,w*Math.min(devicePixelRatio,1.5))
 const alvo=Math.max(640,Math.round(base*escala3D/16)*16)
 const altura=toque.matches?Math.round(alvo*(canvas.clientHeight||540)/w):alvo*9/16
 const escala=Math.min(1,1600/altura)
 const larguraFinal=Math.round(alvo*escala),alturaFinal=Math.round(altura*escala)
 if(canvas.width!==larguraFinal||canvas.height!==alturaFinal){canvas.width=larguraFinal;canvas.height=alturaFinal}
 const dados=jogo.UTF8ToString(jogo._quadro(dt,canvas.width,canvas.height))
 painel(dados)
 const saida=jogo.UTF8ToString(jogo._enviar())
 if(saida&&rede)rede.enviar(saida)
 else if(saida&&ws?.bufferedAmount<16384)enviar(saida)
 animacao=requestAnimationFrame(passo)
}
function exibir(solo){
 el('abrirDev').hidden=!solo
 el('convite').hidden=!rede
 el('cancelar').hidden=true
 el('carga').hidden=true
 el('sair').textContent=solo?'Multiplayer':'Sair da sala'
 el('inicio').hidden=true;el('sala').hidden=false
 el('voz').hidden=el('ouvir').hidden=solo
 if(solo){el('online').textContent='Solo';el('nomes').textContent='Santos • SP'}
 inicioMedicao=0;escala3D=1
 rodando=true;anterior=performance.now()
 animacao=requestAnimationFrame(passo)
}
function finalizar(motivo){
 el('consoleDev').close()
 el('cancelar').hidden=true
 el('carga').hidden=true
 soltarToques();rodando=false;cancelAnimationFrame(animacao);sincronizarFala(-1,0);vozesMac.length=0
 if(document.pointerLockElement===canvas)document.exitPointerLock()
 rede?.fechar();rede=null;ws=null;desligar();for(const n of pares.keys())limparPar(n)
 participantes=[];ativos=[];audio?.close();audio=worklet=null
 pressionadas.clear();fila.clear();ctx.clearRect(0,0,1280,720)
 el('inicio').hidden=false;el('sala').hidden=true
 el('criar').disabled=el('iniciar').disabled=el('solo').disabled=carregando=false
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
async function entrar(solo,criar=false){
 if(carregando||rodando)return
 carregando=el('criar').disabled=el('iniciar').disabled=el('solo').disabled=true
 el('erro').textContent='Carregando a cidade em 3D…'
 if(!solo)ativarSom()
 try{
  await preparar()
  jogo._sessao()
  if(solo)return exibir(true)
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
el('solo').onclick=()=>entrar(true)
el('sair').onclick=()=>{
 if(ws){desligar();ws.close(1000,'Você saiu da sala.')}
 else {
  if(document.fullscreenElement)document.exitFullscreen()
  finalizar('O microfone começa desligado.')
 }
}
el('tela').onclick=()=>document.fullscreenElement?document.exitFullscreen():el('sala').requestFullscreen?.()
const codigos={Atirar:7,Tab:9,Control:17,Enter:13,Shift:16,Escape:27,Space:32,ArrowUp:119,ArrowDown:115,ArrowLeft:97,ArrowRight:100}
async function copiarPonto(){
 const texto=jogo.UTF8ToString(jogo._coordenadas())
 if(!texto)return
 try{
  await navigator.clipboard.writeText(texto)
  aviso('Coordenadas copiadas')
 }catch{
  prompt('Copie as coordenadas do objeto',texto)
 }
}
function tecla(k,on){
 if(!rodando||on===pressionadas.has(k))return
 if(on&&k==='Enter'&&marcando){copiarPonto();return}
 if(on)pressionadas.add(k);else pressionadas.delete(k)
 jogo._tecla(codigos[k]??k.charCodeAt(0),Number(on))
}
const consoleDev=el('consoleDev')
let ultimoDev=''
function abrirDev(){
 if(!rodando||el('abrirDev').hidden)return
 if(consoleDev.open){consoleDev.close();return}
 soltarToques()
 for(const k of pressionadas)tecla(k,false)
 if(document.pointerLockElement)document.exitPointerLock()
 el('respostaDev').textContent=jogo.cwrap('comandoDev','string',['string'])('ajuda')
 consoleDev.showModal()
 el('cmdDev').focus()
}
el('abrirDev').onclick=abrirDev
el('fecharDev').onclick=()=>consoleDev.close()
el('linhaDev').onsubmit=e=>{
 e.preventDefault()
 ultimoDev=el('cmdDev').value
 el('respostaDev').textContent=jogo.cwrap('comandoDev','string',['string'])(ultimoDev)
 el('cmdDev').value=''
 el('cmdDev').focus()
}
function teclado(e){
 if(rodando&&e.code==='F3'&&!el('abrirDev').hidden){
  e.preventDefault()
  if(!e.repeat&&e.type==='keydown')abrirDev()
  return
 }
 if(consoleDev.open){
  if(e.key==='ArrowUp'&&e.type==='keydown'){e.preventDefault();el('cmdDev').value=ultimoDev}
  return
 }
 if(!rodando||e.metaKey||e.altKey)return
 if(e.type==='keydown'&&e.code==='KeyT'&&!e.repeat&&!el('voz').hidden){e.preventDefault();el('voz').click();return}
 if(['Minus','Equal','NumpadAdd','NumpadSubtract'].includes(e.code)&&!e.ctrlKey){
  if(e.type==='keydown'){
   sens=Math.max(5,Math.min(150,sens+(['Minus','NumpadSubtract'].includes(e.code)?-5:5)))
   jogo._ajustar(sens);aviso('Mouse '+sens+'%')
   try{localStorage.setItem('santos-sens',sens)}catch{}
  }
  return
 }
 const k=e.code==='Space'?'Space':e.key.length===1?e.key.toLowerCase():e.key
 if(!/^(?:[a-z01234567]|Arrow(Up|Down|Left|Right)|Shift|Enter|Escape|Space|Tab|Control)$/.test(k))return
 e.preventDefault();tecla(k,e.type==='keydown')
}
window.addEventListener('keydown',teclado)
window.addEventListener('keyup',teclado)
window.addEventListener('blur',()=>{soltarToques();for(const k of pressionadas)tecla(k,false)})
window.addEventListener('pagehide',()=>{desligar();rede?.fechar();ws?.close()})
canvas.oncontextmenu=e=>e.preventDefault()
const arrastos=new Map()
function pulsar(k){tecla(k,true);tecla(k,false)}
el('voltar').onclick=()=>pulsar('Escape')
canvas.onpointerdown=e=>{
 if(!rodando)return
 const r=el('hud').getBoundingClientRect()
 if(marcando)return
 if(pausado)return pulsar('Escape')
 if(cena)return pulsar('Space')
 if(emMapa||telefone)return jogo._apontar((e.clientX-r.left)*1280/r.width,(e.clientY-r.top)*720/r.height)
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
const stick=document.querySelector('#joystick'),nub=document.querySelector('#analog'),sticks=new Map()
function moverStick(e){
 const r=stick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2
 let dx=e.clientX-cx,dy=e.clientY-cy,mag=Math.hypot(dx,dy),lim=r.width*.32
 if(mag>lim){dx*=lim/mag;dy*=lim/mag}
 nub.style.transform=`translate(${dx}px,${dy}px)`
 const x=(e.clientX-cx)/lim,y=(e.clientY-cy)/lim
 const dir={w:y<-.25,s:y>.25,a:x<-.25,d:x>.25}
 for(const [k,on] of Object.entries(dir))tecla(k,on&&Math.abs(k==='w'||k==='s'?y:x)>.25)
}
stick.onpointerdown=e=>{e.preventDefault();if(sticks.size)return;stick.setPointerCapture(e.pointerId);sticks.set(e.pointerId,true);moverStick(e)}
stick.onpointermove=e=>{if(sticks.has(e.pointerId))moverStick(e)}
function liberarStick(e){if(!sticks.has(e.pointerId))return;sticks.delete(e.pointerId);for(const k of ['w','a','s','d'])tecla(k,false);nub.style.transform=''}
stick.onpointerup=stick.onpointercancel=liberarStick;stick.onlostpointercapture=liberarStick
el('novidades').hidden=false
 try{if(!localStorage.getItem('santos-novidades-17-1')){el('changelog').showModal();localStorage.setItem('santos-novidades-17-1','1')}}catch{}
el('novidades').onclick=()=>el('changelog').showModal()
canvas.addEventListener('webglcontextlost',()=>location.reload())
let modoAtual=''
const botoes=new Map()
function soltarBotao({pointerId}){
 const b=botoes.get(pointerId)
 if(!b)return
 botoes.delete(pointerId)
 b.el.classList.remove('pressionado')
 tecla(b.key,false)
}
function soltarToques(){
 for(const pointerId of botoes.keys())soltarBotao({pointerId})
 for(const pointerId of sticks.keys())liberarStick({pointerId})
 if(arrastos.size)jogo._orbitar(0)
 arrastos.clear()
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)soltarToques()})
for(const b of document.querySelectorAll('[data-key]')){
 b.onpointerdown=e=>{
  e.preventDefault()
  if(b.classList.contains('pressionado'))return
  b.setPointerCapture(e.pointerId)
  b.classList.add('pressionado')
  botoes.set(e.pointerId,{el:b,key:b.dataset.key})
  tecla(b.dataset.key,true)
 }
 b.onpointerup=b.onpointercancel=b.onlostpointercapture=soltarBotao
}

// Inicia a exploração local sem abrir conexão com a sala ou pedir microfone.
const codigoConvite=new URLSearchParams(location.hash.slice(1)).get('sala')
if(codigoValido.test(codigoConvite)){
 el('pin').value=codigoConvite
 finalizar('Convite recebido. Escolha seu apelido para entrar.')
 history.replaceState(null,'',location.pathname+location.search)
}else entrar(true)
