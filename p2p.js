// Transporte da sala. A instância sem tela executa o mesmo servidor C++ do Linux.
const codigoValido=/^[A-Za-z0-9]{8}-[0-9a-f]{10}$/
const ALCANCE_VOZ=10
let rede=null
async function abrirP2P(criar,codigo){
 if(!isSecureContext||!window.RTCPeerConnection)throw Error('Para jogar online, use HTTPS ou localhost com WebRTC.')
 const {joinRoom,createUserIdentity}=await import('./trystero.js')
 const identidade=await createUserIdentity(),eu=identidade.userId
 let servidor,adicionar,comando
 if(criar){
  codigo=eu.slice(0,8)+'-'+Array.from(crypto.getRandomValues(new Uint8Array(5)),x=>x.toString(16).padStart(2,'0')).join('')
  servidor=await Santos3D({canvas,locateFile:nome=>nome+'?v=17.10'})
  servidor._abrirSala()
  adicionar=servidor.cwrap('adicionar','number',['string','number'])
  comando=servidor.cwrap('comando','number',['number','string'])
 }
 const sala=joinRoom({appId:'santos3d-web-v1',identity:identidade,password:codigo,
  maxReceiveBytes:65536,relayConfig:window.SANTOS_RELAYS},codigo.slice(0,8))
 const canal=sala.makeAction('santos')
 const posicoes=new Map(),jogadores=new Map(),audios=new Map(),pendentes=new Map(),enviando=new Set()
 let host=criar?eu:null,ultimo=performance.now(),timer,fechada=false
 function mandar(target,dados){
  return canal.send(dados,{target}).catch(()=>{})
 }
 function fechar(){
  fechada=true;clearInterval(timer)
  for(const id of audios.keys())limpar(id)
  sala.leave().catch(()=>{})
 }
 function limpar(id){
  pendentes.delete(id)
  const a=audios.get(id)
  if(a){a.fonte.disconnect();a.gain.disconnect();a.elemento.srcObject=null;audios.delete(id)}
 }
 function monitorar(id,midia){
  limpar(id)
  if(!audio||!midia.getAudioTracks().length)return
  // Chromium precisa de um elemento de mídia para iniciar o áudio WebRTC.
  const elemento=new Audio()
  elemento.muted=true;elemento.srcObject=midia;elemento.play().catch(()=>{})
  const fonte=audio.createMediaStreamSource(midia),gain=audio.createGain(),nivel=audio.createAnalyser()
  nivel.fftSize=1024
  fonte.connect(nivel).connect(gain).connect(audio.destination)
  gain.gain.value=Number(id!==eu&&ouvindo&&dentroDoAlcance(id))
  audios.set(id,{elemento,fonte,gain,nivel,amostra:new Float32Array(1024),ate:0})
 }
 function dentroDoAlcance(id){
  const p=posicoes.get(jogadores.get(id)?.nome)
  return !!p&&Math.hypot(posicaoJogador.x-p.x,posicaoJogador.y-p.y)<=ALCANCE_VOZ
 }
 function mostrar(){
  const nomes=[]
  for(const [id,j] of jogadores){
   const a=audios.get(id)
   if(a&&id!==eu)a.gain.gain.value=Number(ouvindo&&dentroDoAlcance(id))
   if(j.mic&&a){
    a.nivel.getFloatTimeDomainData(a.amostra)
    let soma=0
    for(const x of a.amostra)soma+=x*x
    if(soma/a.amostra.length>.000225)a.ate=performance.now()+300
   }
   nomes.push(j.nome+(id===host?' ★':'')+(j.mic&&id!==eu&&!dentroDoAlcance(id)?' · longe':j.mic?(a?.ate>performance.now()?' ● falando':' · mic'):''))
  }
  const texto=nomes.join('   ·   ')
  if(el('nomes').textContent!==texto)el('nomes').textContent=texto
  const total=jogadores.size+'/8'
  if(el('online').textContent!==total)el('online').textContent=total
 }
 function transmitir(id){
  if(stream&&id!==eu&&jogadores.has(id)&&sala.getUsers()[id])
   sala.addStream(stream,{target:id}).catch(()=>{if(!fechada)aviso('Não foi possível compartilhar a voz com um participante.')})
 }
 function publicar(){
  const lista=Array.from(jogadores,([id,j])=>[id,j.nome,j.mic,null,j.appearance||0])
  for(const id of jogadores.keys())if(id!==eu)mandar(id,{lista})
  mostrar()
 }
 function microfone(midia){
  if(midia){
   monitorar(eu,midia)
   for(const id of jogadores.keys())transmitir(id)
  }else{
   limpar(eu)
   if(stream)sala.removeStream(stream)
  }
  if(criar){jogadores.get(eu).mic=!!midia;publicar()}
  else if(host)mandar(host,{mic:!!midia})
 }
 function aceitar(id,nome,appearance=0){
  if(jogadores.has(id)||typeof nome!=='string'||!/^[A-Za-z0-9_-]{1,14}$/.test(nome))return
  const vaga=adicionar(nome,Number.isInteger(appearance)&&appearance>=0&&appearance<8?appearance:0)
  if(vaga<0)return mandar(id,{erro:true})
  jogadores.set(id,{nome,vaga,mic:false,appearance})
  publicar();transmitir(id)
 }
 function retirar(id){
  limpar(id)
  if(id===host)return finalizar('O anfitrião saiu ou perdeu a conexão.')
  if(criar&&jogadores.has(id)){
   servidor._remover(jogadores.get(id).vaga)
   jogadores.delete(id);publicar()
  }
 }
 function aplicar(dados){
  if(!pacote(dados))return finalizar('Dados incompatíveis com a sala.')
  // As coordenadas já vêm no estado da partida, inclusive as do anfitrião.
  for(const linha of dados.split('\n')){
   if(linha.startsWith('FRAME '))posicoes.clear()
   if(linha.startsWith('PLAYER ')){
    const campos=linha.split(' ')
    posicoes.set(campos[2],{x:+campos[6],y:+campos[7]})
   }
  }
  ultimo=performance.now()
  if(!rodando&&dados.includes('SPAWN '))exibir(false)
 }
 function ciclo(){
  if(fechada)return
  if(!criar){
   if(performance.now()-ultimo>20000)return finalizar('Sem resposta do anfitrião. Confira o código e a rede.')
  }else{
   servidor._simular()
   for(const [id,j] of jogadores){
    if(enviando.has(id))continue
    const dados=servidor.UTF8ToString(servidor._mensagens(j.vaga))
    if(id===eu)aplicar(dados)
    else{
     enviando.add(id)
     mandar(id,dados).finally(()=>enviando.delete(id))
    }
   }
  }
  if(rodando)mostrar()
 }
 rede={codigo,fechar,microfone,ouvir(){
  for(const [id,a] of audios)if(id!==eu)a.gain.gain.value=Number(ouvindo&&dentroDoAlcance(id))
 },enviar(dados){
  if(criar)comando(0,dados)
  else mandar(host,dados)
 }}
 canal.onMessage((msg,{userId:id})=>{
  if(fechada||!msg)return
  if(criar){
   const j=jogadores.get(id)
   if(!j)return aceitar(id,msg.nome,msg.appearance)
   if(typeof msg==='string'){
    if(msg.length>8192||!comando(j.vaga,msg))retirar(id)
   }else{
    if(typeof msg.mic==='boolean')j.mic=msg.mic
    if(typeof msg.mic==='boolean')publicar()
   }
  }else if(id===host){
   if(typeof msg==='string')return aplicar(msg)
   if(msg.erro)return finalizar('Sala cheia ou apelido em uso.')
   if(!Array.isArray(msg.lista)||msg.lista.length>8)return
   const antes=new Set(jogadores.keys())
   jogadores.clear()
   for(const item of msg.lista){
    if(!Array.isArray(item))continue
    const [uid,nome,mic,pos,appearance]=item
    if(typeof uid!=='string'||typeof nome!=='string')continue
    jogadores.set(uid,{nome,mic,pos,appearance})
    if(pendentes.has(uid))monitorar(uid,pendentes.get(uid))
    if(!antes.delete(uid))transmitir(uid)
   }
   for(const uid of antes){
    if(stream&&sala.getUsers()[uid])sala.removeStream(stream,{target:uid})
    limpar(uid)
   }
   mostrar()
  }
 })
 sala.onUserJoin(({userId:id})=>{
  if(fechada)return
  if(!host&&id.startsWith(codigo.slice(0,8))){
   host=id;mandar(id,{nome:apelido,appearance:aparencia})
  }
  transmitir(id)
 })
 sala.onUserLeave(({userId})=>{if(!fechada)retirar(userId)})
 sala.onPeerStream((midia,{userId})=>{
  if(fechada)return
  if(jogadores.has(userId))monitorar(userId,midia)
  else if(!criar&&pendentes.size<8)pendentes.set(userId,midia)
 })
 el('cancelar').hidden=criar
 el('pin').value=codigo
 el('convite').textContent='Copiar convite · '+codigo
 if(criar)aceitar(eu,apelido,aparencia)
 timer=setInterval(ciclo,50)
 sala.ready.catch(()=>{if(!fechada)finalizar('Falha ao iniciar o WebRTC.')})
}
