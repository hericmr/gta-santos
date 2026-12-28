'use strict'
// Painel de desempenho: F3 mostra, F4 grava as medidas em CSV. O que não pode ser medido aparece como tal.
const painelDesempenho=(()=>{
 const MAXIMO=1800 // últimos quadros considerados: 30 s a 60 quadros por segundo
 let aberto=false,gravando=null,caixa=null,motor=null,estado=()=>({})
 let tempos=[],cpu=[],gpu=[],inicio=0,ultima=0,quadros=0
 let gl=null,ext=null,consulta=null,pendentes=[]
 const media=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:NaN
 function resumo(lista){
  const o=[...lista].sort((a,b)=>a-b),n=o.length
  if(!n)return {media:NaN,p95:NaN,p99:NaN,baixo:NaN}
  // 1% low: média dos quadros mais demorados, em quadros por segundo.
  const piores=o.slice(-Math.max(1,Math.round(n*.01)))
  return {media:media(o),p95:o[Math.ceil(n*.95)-1],p99:o[Math.ceil(n*.99)-1],baixo:1000/media(piores)}
 }
 const ativo=()=>aberto||!!gravando
 function preparar(){
  tempos=[];cpu=[];gpu=[];quadros=0;ultima=performance.now()
  motor?._medirQuadros(ativo()?1:0)
  if(gl||!motor)return
  gl=document.getElementById('jogo').getContext('webgl2')
  ext=gl?.getExtension('EXT_disjoint_timer_query_webgl2')||null
 }
 function lerPlaca(){
  while(pendentes.length&&gl.getQueryParameter(pendentes[0],gl.QUERY_RESULT_AVAILABLE)){
   const q=pendentes.shift()
   if(!gl.getParameter(ext.GPU_DISJOINT_EXT))gpu.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6)
   gl.deleteQuery(q)
  }
 }
 function medidas(){
  const r=resumo(tempos),agora=performance.now(),m={}
  for(const l of motor.UTF8ToString(motor._lerDiagnostico()).split('\n')){const [k,v]=l.split(' ');m[k]=+v}
  const e=estado(),janela=(agora-ultima)/1000
  const dados={fps:quadros/janela,fpsMedio:1000/r.media,fps1Baixo:r.baixo,quadroMs:r.media,p95Ms:r.p95,p99Ms:r.p99,
   cpuMs:media(cpu),gpuMs:media(gpu),fisicaMs:m.fisica,iaMs:m.ia,simulacaoMs:m.simulacao,desenhoMs:m.desenho,
   memoriaMB:motor.HEAPU8.byteLength/1048576,texturasMB:m.texturas,modelos:m.modelos,setores:m.setores,comparacoes:m.comparacoes,
   veiculos:m.veiculos,veiculosSimples:m.veiculosSimples,pedestres:m.pedestres,pedestresSimples:m.pedestresSimples,
   objetos:m.objetos,chamadas:m.chamadas,triangulos:m.triangulos,resolucao:e.resolucao,perfil:e.perfil}
  quadros=0;ultima=agora;cpu=[];gpu=[]
  return dados
 }
 function mostrar(d){
  const n=(v,casas=1,fim='')=>Number.isFinite(v)?v.toFixed(casas)+fim:'não disponível'
  const linhas=[['FPS atual',n(d.fps)],['FPS médio',n(d.fpsMedio)],['1% mais lentos',n(d.fps1Baixo,1,' FPS')],
   ['Tempo por quadro',n(d.quadroMs,1,' ms')],['P95',n(d.p95Ms,1,' ms')],['P99',n(d.p99Ms,1,' ms')],null,
   ['Processador',n(d.cpuMs,2,' ms')],['Placa de vídeo',n(d.gpuMs,2,' ms')],['Física do veículo',n(d.fisicaMs,2,' ms')],
   ['Decisões do trânsito',n(d.iaMs,2,' ms')],['Simulação inteira',n(d.simulacaoMs,2,' ms')],['Desenho',n(d.desenhoMs,2,' ms')],null,
   ['Memória do jogo',n(d.memoriaMB,0,' MB')],['Texturas',n(d.texturasMB,0,' MB')],['Modelos carregados',n(d.modelos,0)],
   ['Setores ativos',n(d.setores,0)],['Comparações por quadro',n(d.comparacoes,0)],null,
   ['Veículos: completos / simples',n(d.veiculos,0)+' / '+n(d.veiculosSimples,0)],
   ['Pedestres: completos / simples',n(d.pedestres,0)+' / '+n(d.pedestresSimples,0)],
   ['Objetos visíveis',n(d.objetos,0)],['Chamadas de desenho',n(d.chamadas,0)],['Triângulos',n(d.triangulos,0)],null,
   ['Resolução',d.resolucao],['Perfil',d.perfil]]
  caixa.textContent='GRB — DESEMPENHO\n'+linhas.map(l=>l?l[0].padEnd(31)+l[1]:'').join('\n')+(gravando?'\n\n● Gravando • F4 salva':'\n\nF4 grava em CSV')
 }
 function salvar(){
  const [primeira]=gravando
  if(!primeira)return
  const nomes=Object.keys(primeira)
  const csv=[nomes.join(','),...gravando.map(l=>nomes.map(k=>typeof l[k]==='number'?Number.isFinite(l[k])?+l[k].toFixed(3):'':`"${l[k]}"`).join(','))].join('\n')
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}))
  a.download='grb-desempenho-'+new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')+'.csv'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 }
 return {
  resumo,
  ligar(m,leitura){motor=m;estado=leitura},
  alternar(){
   aberto=!aberto
   if(!caixa){caixa=document.createElement('pre');caixa.id='painelDesempenho';document.getElementById('vista').append(caixa)}
   caixa.hidden=!aberto;caixa.textContent='GRB — DESEMPENHO\nMedindo…'
   if(!gravando)preparar()
  },
  gravar(){
   if(gravando){salvar();const n=gravando.length;gravando=null;if(!aberto)motor._medirQuadros(0);return n+' s de medidas salvos em CSV'}
   const antes=ativo();gravando=[];if(!antes)preparar()
   return 'Gravando desempenho. F4 de novo salva o arquivo'
  },
  // Em volta do trabalho de cada quadro.
  antes(intervalo){
   if(!ativo())return
   if(intervalo>0&&intervalo<1000){tempos.push(intervalo);if(tempos.length>MAXIMO)tempos.shift()}
   quadros++
   if(ext&&pendentes.length<8){consulta=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,consulta)}
   inicio=performance.now()
  },
  depois(){
   if(!ativo())return
   cpu.push(performance.now()-inicio)
   if(consulta){gl.endQuery(ext.TIME_ELAPSED_EXT);pendentes.push(consulta);consulta=null}
   if(ext)lerPlaca()
   if(performance.now()-ultima<1000)return
   const d=medidas()
   if(gravando)gravando.push({segundo:gravando.length+1,...d})
   if(aberto)mostrar(d)
  }
 }
})()
if(typeof module!=='undefined')module.exports=painelDesempenho
