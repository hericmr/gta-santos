'use strict'
// Editor de mapa do GRB. Mostra os mesmos dados do jogo e grava um texto que ele lê.
const el=id=>document.getElementById(id)
const PISOS={grama:['Grama','#6f9a3e'],calcadao:['Calçadão','#b98f7f'],calcada:['Calçada','#dedacf'],concreto:['Concreto','#cdbda7'],asfalto:['Asfalto','#5d5c61'],ciclovia:['Ciclovia','#b85f42'],areia:['Areia','#e2c69d'],terra:['Terra','#8a5f3f']}
const OBJETOS={viatura:['Viatura','#313945',4.6,1.95],policial:['Policial','#6d7480',.6,.6],cavalete:['Cavalete','#e5641e',.35,2],cone:['Cone','#ec5a1c',.4,.4],tenda:['Tenda','#6c7780',3.1,3.1],carro:['Carro','#3a86b0',4.4,1.85]}
const ARVORES={setecopas:'Chapéu-de-sol',palmeira:'Palmeira',imperial:'Palmeira imperial',figueira:'Figueira',ipe:'Ipê',flamboyant:'Flamboyant',inga:'Ingá',jambolao:'Jambolão',cassia:'Cássia',paineira:'Paineira'}
const CORES={0x646266:['Rua','#6b696e'],0xe2c69d:['Areia','#e2c69d'],0x418c93:['Água','#418c93'],0xdedacf:['Calçada','#dedacf'],0xe5dfca:['Calçadão','#d9cbb0'],0xcdbda7:['Quadra (concreto)','#cdbda7'],0xabaea6:['Concreto','#abaea6'],0xd3ccc0:['Caminho de concreto','#d3ccc0'],0x85984e:['Área verde','#85984e'],0x74904c:['Área verde','#74904c'],0xb85f42:['Ciclovia','#b85f42']}
const FERRAMENTAS=[['mover','Selecionar','#fff'],['monumentos','Monumentos','#ffbe1f'],null,['trocar','Trocar piso','#6f9a3e'],['desenhar','Desenhar piso','#b85f42'],null,['posto','Posto da PM','#c8202c'],['viatura','Viatura','#313945'],['policial','Policial','#6d7480'],['cavalete','Cavalete','#e5641e'],['cone','Cone','#ffa04d'],['tenda','Tenda','#6c7780'],['carro','Carro','#3a86b0'],null,['arvore','Árvore','#3f7a35'],['predio','Prédio','#a88f78'],['apagar','Apagar','#c94b4b'],['nota','Anotação','#ffe27a']]
const DICAS={monumentos:'Escolha um monumento na lista ou no mapa.',mover:'Toque em um item para mudar. Arraste o mapa para andar.',trocar:'Toque no chão que está errado. O trecho inteiro muda para o piso escolhido.',desenhar:'Toque nos cantos da área. Feche no primeiro ponto ou com Enter.',posto:'Coloca viatura, dois policiais, cavaletes e cones, alinhados com a rua.',arvore:'Toque onde a árvore deve ficar.',predio:'Toque em um prédio para apagar ou mudar a altura.',apagar:'Toque em árvore, poste ou item do editor para apagar.',nota:'Deixe um recado no mapa. Não aparece no jogo.'}
const CHAVE='grb-mapa',tela=el('mapa'),ctx=tela.getContext('2d')
const SETOR=256,MIN_X=-80*256,MIN_Y=-14*256
const vista={x:760,y:4300,k:2.2}
let itens=[],escolhido=null,ferramenta='mover',piso='concreto',especie='setecopas',rascunho=[],mouse=null
let passado=[],futuro=[],largura=0,altura=0,pedido=0
const setores=new Map(),casas=new Map(),arvores=new Map(),postes=new Map(),gramas=new Map(),imagens=new Map(),blocos=new Map(),baixados=new Set()
let vias=[],viasPorSetor=new Map(),lugares=new Map(),regionais=null,indiceRegional=new Map()
const chaveDe=(x,y)=>Math.floor(x/SETOR)+'_'+Math.floor(y/SETOR)
const guardar=(m,k,v)=>{const l=m.get(k);if(l)l.push(v);else m.set(k,[v])}
const redesenhar=()=>{if(!pedido)pedido=requestAnimationFrame(desenhar)}

// Dados do jogo
function lerTerreno(buf){
 const d=new DataView(buf);let o=4
 while(o<buf.byteLength){
  const i=d.getInt16(o,true),j=d.getInt16(o+2,true),cor=d.getUint32(o+4,true),n=d.getUint32(o+8,true);o+=12
  guardar(setores,i+'_'+j,{cor,ox:i*SETOR,oy:j*SETOR,xy:new Uint16Array(buf.slice(o,o+n*12))});o+=n*12
 }
}
function lerGrama(buf){
 const d=new DataView(buf);let o=4
 while(o<buf.byteLength){
  const i=d.getInt16(o,true),j=d.getInt16(o+2,true),n=d.getUint32(o+4,true);o+=8
  gramas.set(i+'_'+j,{cor:'grama',ox:i*SETOR,oy:j*SETOR,xy:new Uint16Array(buf.slice(o,o+n*12))});o+=n*12
 }
}
function lerCidade(texto){
 for(const linha of texto.split('\n')){
  const a=linha.split(' ');if(a.length<5)continue
  const h=+a[1],n=+a[2],p=[];for(let i=0;i<n;i++)p.push([+a[3+2*i],+a[4+2*i]])
  const nome=a.slice(3+2*n).join(' ')
  if(a[0]==='house')incluirCasa(p,h)
  else if(a[0]==='tree')guardar(arvores,chaveDe(...p[0]),{p:p[0],h})
  else if(a[0]==='lamp')guardar(postes,chaveDe(...p[0]),{p:p[0]})
  else if(a[0]==='bairro')lugares.set(nome,p.reduce((s,q)=>[s[0]+q[0]/n,s[1]+q[1]/n],[0,0]))
  else if(a[0]==='road'){
   vias.push({nome,p,h})
   for(let i=1;i<n;i++){const m=[(p[i][0]+p[i-1][0])/2,(p[i][1]+p[i-1][1])/2];guardar(viasPorSetor,chaveDe(...m),[p[i-1],p[i],h,nome])}
   if(nome!=='-'&&!lugares.has(nome))lugares.set(nome,p[n>>1])
  }
 }
}
function incluirCasa(p,h){let x=0,y=0;for(const q of p){x+=q[0]/p.length;y+=q[1]/p.length}guardar(casas,chaveDe(x,y),{p,h,c:[x,y]})}
function lerRegionais(buf){
 const d=new DataView(buf),n=d.getUint32(4,true);let o=8;regionais=d
 for(let i=0;i<n;i++){
  const x=d.getInt16(o,true),y=d.getInt16(o+2,true),v=d.getUint8(o+5)
  guardar(indiceRegional,Math.floor(x/4)+'_'+Math.floor(y/4),o);o+=6+4*v
 }
}
function abrirRegionais(k){
 const lista=indiceRegional.get(k);if(!lista)return
 indiceRegional.delete(k)
 for(let o of lista){
  const x=regionais.getInt16(o,true)*64,y=regionais.getInt16(o+2,true)*64,h=regionais.getUint8(o+4)/2,n=regionais.getUint8(o+5),p=[];o+=6
  for(let i=0;i<n;i++,o+=4)p.push([x+regionais.getInt16(o,true)/8,y+regionais.getInt16(o+2,true)/8])
  incluirCasa(p,h)
 }
}
async function baixar(url,tipo='arrayBuffer'){const r=await fetch(url);if(!r.ok)throw Error(url+' '+r.status);return r[tipo]()}
let ocupado=0
function pedirTerreno(i,j){
 const k=Math.floor(i/4)+'_'+Math.floor(j/4)
 if(baixados.has(k)||!window.setoresSantos?.has(k)||ocupado>3)return
 baixados.add(k);ocupado++
 baixar('dados/partes/'+k+'.bin').then(lerTerreno).catch(()=>setTimeout(()=>baixados.delete(k),4000)).finally(()=>{ocupado--;redesenhar()})
}

// Desenho
const telaDe=p=>[(p[0]-vista.x)*vista.k+largura/2,(p[1]-vista.y)*vista.k+altura/2]
const mundoDe=(x,y)=>[(x-largura/2)/vista.k+vista.x,(y-altura/2)/vista.k+vista.y]
function caminhoTris(c){
 const g=new Path2D(),t=c.xy
 for(let i=0;i<t.length;i+=6){g.moveTo(c.ox+t[i]/128,c.oy+t[i+1]/128);g.lineTo(c.ox+t[i+2]/128,c.oy+t[i+3]/128);g.lineTo(c.ox+t[i+4]/128,c.oy+t[i+5]/128);g.closePath()}
 return g
}
function contorno(g,p){p.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1]));g.closePath()}
const ordemCor=c=>c===0x418c93?0:c===0x646266?2:1
function pintarSetor(c,k){
 const camadas=setores.get(k);if(!camadas)return
 if(!camadas.pronto){camadas.sort((a,b)=>ordemCor(a.cor)-ordemCor(b.cor));camadas.pronto=true}
 c.lineWidth=.07
 for(const a of camadas){a.g??=caminhoTris(a);c.fillStyle=c.strokeStyle=CORES[a.cor]?.[1]||'#bbb';c.fill(a.g);c.stroke(a.g)}
 const g=gramas.get(k);if(g){g.g??=caminhoTris(g);c.fillStyle=c.strokeStyle=PISOS.grama[1];c.fill(g.g);c.stroke(g.g)}
 let lista=viasPorSetor.get(k)
 if(lista){c.strokeStyle='#f6c94a';c.lineWidth=.18;c.setLineDash([3,3.5]);c.beginPath();for(const v of lista)if(v[2]>=5){c.moveTo(...v[0]);c.lineTo(...v[1])}c.stroke();c.setLineDash([])}
}
function pintarPredios(c,k){
 abrirRegionais(k);const l=casas.get(k);if(!l)return
 if(!l.g||l.total!==l.length){l.total=l.length;l.g=new Path2D();for(const s of l)contorno(l.g,s.p)}
 c.fillStyle='#a5907bcc';c.strokeStyle='#5c4c3d';c.lineWidth=Math.max(.15,.8/vista.k);c.fill(l.g);c.stroke(l.g)
}
function blocoPronto(k){
 let b=blocos.get(k)
 if(!b||b.feito!==(setores.get(k)?.length||0)+(casas.get(k)?1000:0)+(regionais?5000:0)){
  b={c:b?.c||document.createElement('canvas')};b.c.width=b.c.height=384
  const c=b.c.getContext('2d'),[i,j]=k.split('_').map(Number)
  c.scale(1.5,1.5);c.translate(-i*SETOR,-j*SETOR);pintarSetor(c,k)
  // Um prédio na divisa pertence a um bloco só, mas aparece nos vizinhos.
  for(let x=i-1;x<=i+1;x++)for(let y=j-1;y<=j+1;y++)pintarPredios(c,x+'_'+y)
  b.feito=(setores.get(k)?.length||0)+(casas.get(k)?1000:0)+(regionais?5000:0)
 }
 blocos.delete(k);blocos.set(k,b);if(blocos.size>150)blocos.delete(blocos.keys().next().value)
 return b.c
}
function fundo(){
 const lado=2048,a=mundoDe(0,0),b=mundoDe(largura,altura)
 for(let i=Math.max(0,Math.floor((a[0]-MIN_X)/lado));i<=Math.min(12,Math.floor((b[0]-MIN_X)/lado));i++)for(let j=Math.max(0,Math.floor((a[1]-MIN_Y)/lado));j<=Math.min(8,Math.floor((b[1]-MIN_Y)/lado));j++){
  const k=i+'_'+j;let im=imagens.get(k)
  if(!im){im=new Image();im.onload=redesenhar;im.src='dados/partes/m'+k+'.png';imagens.set(k,im)}
  if(im.naturalWidth)ctx.drawImage(im,MIN_X+i*lado,MIN_Y+j*lado,im.naturalWidth*4,im.naturalHeight*4)
 }
}
function pintarItem(c,m,forte){
 if(m.t==='versao')return
 const px=1/vista.k
 if(m.t==='piso'||m.t==='malha'){
  if(!m.g){m.g=new Path2D();if(m.t==='piso')contorno(m.g,m.pts);else for(let i=0;i<m.pts.length;i+=3)contorno(m.g,m.pts.slice(i,i+3))}
  c.fillStyle=PISOS[m.piso][1];c.fill(m.g)
  if(m.t==='malha'){c.strokeStyle=c.fillStyle;c.lineWidth=.07;c.stroke(m.g)}
  if(m.t==='piso'||forte){c.strokeStyle=forte?'#ffbe1f':'#0008';c.lineWidth=(forte?2.5:1)*px;c.stroke(m.g)}
  return
 }
 if(m.t==='predio'){
  const s=casaEm([m.x,m.y]);if(s){const g=new Path2D();contorno(g,s.p);c.fillStyle=m.h?'#7a9cc4':'#d9534fb0';c.fill(g);c.strokeStyle=forte?'#ffbe1f':'#222';c.lineWidth=(forte?2.5:1)*px;c.stroke(g)}
  rotulo(c,m.x,m.y,m.h?m.h+' m':'apagado');return
 }
 c.save();c.translate(m.x,m.y)
 if(m.t==='arvore'){copa(c,0,0,m.h*.28,'#2f8a3a');c.restore();if(forte)anel(c,m,m.h*.3);return}
 if(m.t==='semarvore'||m.t==='semposte'){const r=Math.max(1.2,5*px);c.strokeStyle='#e03a3a';c.lineWidth=Math.max(.3,2*px);c.beginPath();c.moveTo(-r,-r);c.lineTo(r,r);c.moveTo(r,-r);c.lineTo(-r,r);c.stroke();c.restore();if(forte)anel(c,m,2);return}
 if(m.t==='nota'){const r=Math.max(1,9*px);c.fillStyle='#ffe27a';c.strokeStyle='#332800';c.lineWidth=px;c.beginPath();c.arc(0,0,r,0,7);c.fill();c.stroke();c.restore();rotulo(c,m.x,m.y+r*2.1,m.texto||'(vazia)');if(forte)anel(c,m,r*1.3);return}
 const o=OBJETOS[m.t],e=Math.max(1,11*px/Math.max(o[2],o[3]));c.rotate(m.a);c.scale(e,e)
 const [l,w]=[o[2],o[3]];c.lineWidth=.12;c.strokeStyle='#111'
 if(m.t==='cone'||m.t==='policial'){c.fillStyle=o[1];c.beginPath();c.arc(0,0,l/2,0,7);c.fill();c.stroke();if(m.t==='policial'){c.beginPath();c.moveTo(l*.5,-l*.35);c.lineTo(l*1.1,0);c.lineTo(l*.5,l*.35);c.fillStyle='#fff';c.fill()}}
 else{c.fillStyle=o[1];c.fillRect(-l/2,-w/2,l,w);c.strokeRect(-l/2,-w/2,l,w)
  if(m.t==='viatura'||m.t==='carro'){c.fillStyle='#cfe2ea';c.fillRect(l*.12,-w*.4,l*.13,w*.8);if(m.t==='viatura'){c.fillStyle='#fff';c.fillRect(-l*.44,-w*.4,l*.18,w*.8);c.fillStyle='#e5202c';c.fillRect(-.15,-w*.42,.3,w*.42);c.fillStyle='#2b62e0';c.fillRect(-.15,0,.3,w*.42)}}
  if(m.t==='tenda'){c.beginPath();c.moveTo(-l/2,-w/2);c.lineTo(l/2,w/2);c.moveTo(l/2,-w/2);c.lineTo(-l/2,w/2);c.stroke()}}
 c.restore()
 if(forte){anel(c,m,Math.max(l,w)*e*.62);const [hx,hy]=alca(m);c.strokeStyle='#ffbe1f';c.lineWidth=1.5*px;c.beginPath();c.moveTo(m.x,m.y);c.lineTo(hx,hy);c.stroke();c.fillStyle='#ffbe1f';c.beginPath();c.arc(hx,hy,7*px,0,7);c.fill()}
}
const alca=m=>{const r=Math.max(OBJETOS[m.t][2],OBJETOS[m.t][3])*.6+34/vista.k;return [m.x+Math.cos(m.a)*r,m.y+Math.sin(m.a)*r]}
function anel(c,m,r){c.strokeStyle='#ffbe1f';c.lineWidth=2/vista.k;c.beginPath();c.arc(m.x,m.y,r+4/vista.k,0,7);c.stroke()}
function copa(c,x,y,r,cor){c.fillStyle=cor;c.globalAlpha=.72;c.beginPath();c.arc(x,y,r,0,7);c.fill();c.globalAlpha=1;c.fillStyle='#4a3522';c.beginPath();c.arc(x,y,.25,0,7);c.fill()}
function rotulo(c,x,y,t){if(vista.k<.8)return;const z=13/vista.k;c.font=`600 ${z}px system-ui`;c.textAlign='center';c.textBaseline='middle';c.lineWidth=z*.28;c.lineJoin='round';c.strokeStyle='#0d151a';c.fillStyle='#fff';const s=t.length>42?t.slice(0,40)+'…':t;c.strokeText(s,x,y);c.fillText(s,x,y)}
function visiveis(){const a=mundoDe(0,0),b=mundoDe(largura,altura),l=[];for(let i=Math.floor(a[0]/SETOR);i<=Math.floor(b[0]/SETOR);i++)for(let j=Math.floor(a[1]/SETOR);j<=Math.floor(b[1]/SETOR);j++)l.push([i,j]);return l}
function desenhar(){
 pedido=0;const dpr=Math.min(2,devicePixelRatio||1),r=tela.getBoundingClientRect();largura=r.width;altura=r.height
 if(tela.width!==Math.round(largura*dpr)||tela.height!==Math.round(altura*dpr)){tela.width=Math.round(largura*dpr);tela.height=Math.round(altura*dpr)}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#418c93';ctx.fillRect(0,0,largura,altura)
 ctx.translate(largura/2,altura/2);ctx.scale(vista.k,vista.k);ctx.translate(-vista.x,-vista.y)
 fundo()
 const perto=vista.k>=.45?visiveis():[],direto=vista.k>2.4
 for(const [i,j] of perto){
  const k=i+'_'+j;if(!setores.has(k)){pedirTerreno(i,j);continue}
  if(direto)pintarSetor(ctx,k);else ctx.drawImage(blocoPronto(k),i*SETOR,j*SETOR,SETOR,SETOR)
 }
 for(const m of itens)if(m.t==='piso'||m.t==='malha')pintarItem(ctx,m,m===escolhido)
 if(direto)for(const [i,j] of perto)pintarPredios(ctx,i+'_'+j)
 if(vista.k>1)for(const [i,j] of perto){
  for(const a of arvores.get(i+'_'+j)||[])copa(ctx,...a.p,a.h*.28,'#4a7f38')
  if(direto){ctx.fillStyle='#ffd76a';ctx.strokeStyle='#333';ctx.lineWidth=.1;for(const l of postes.get(i+'_'+j)||[]){ctx.beginPath();ctx.arc(...l.p,.5,0,7);ctx.fill();ctx.stroke()}}
 }
 for(const m of itens)if(m.t!=='piso'&&m.t!=='malha')pintarItem(ctx,m,m===escolhido)
 if(vista.k>1.6)nomesDasRuas(perto)
 pintarMonumentos(ctx)
 if(rascunho.length){
  ctx.strokeStyle='#ffbe1f';ctx.lineWidth=2/vista.k;ctx.beginPath();rascunho.forEach((p,i)=>i?ctx.lineTo(...p):ctx.moveTo(...p));if(mouse)ctx.lineTo(...mouse);ctx.stroke()
  if(rascunho.length>1){ctx.globalAlpha=.35;ctx.fillStyle=PISOS[piso][1];ctx.fill();ctx.globalAlpha=1}
  rascunho.forEach((p,i)=>{ctx.fillStyle=i?'#fff':'#ffbe1f';ctx.beginPath();ctx.arc(...p,(i?4:7)/vista.k,0,7);ctx.fill()})
 }
 const m=[10,20,50,100,200,500,1000,2000].find(v=>v*vista.k>70)||5000
 el('escala').textContent=m+' m = '+Math.round(m*vista.k)+' px   zoom '+vista.k.toFixed(1)
}
function nomesDasRuas(perto){
 const vistos=[];ctx.save();ctx.textAlign='center';ctx.textBaseline='middle'
 for(const [i,j] of perto)for(const [a,b,,nome] of viasPorSetor.get(i+'_'+j)||[]){
  if(nome==='-')continue
  const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2,l=Math.hypot(b[0]-a[0],b[1]-a[1])
  if(l*vista.k<70||vistos.some(v=>v[2]===nome&&Math.hypot(v[0]-x,v[1]-y)*vista.k<420))continue
  vistos.push([x,y,nome]);let r=Math.atan2(b[1]-a[1],b[0]-a[0]);if(Math.abs(r)>Math.PI/2)r+=Math.PI
  ctx.save();ctx.translate(x,y);ctx.rotate(r);ctx.font=`600 ${12/vista.k}px system-ui`;ctx.lineWidth=3/vista.k;ctx.strokeStyle='#2b2a2e';ctx.fillStyle='#fff';ctx.strokeText(nome,0,0);ctx.fillText(nome,0,0);ctx.restore()
 }
 ctx.restore()
}

// Geometria
function dentro(p,q){let h=false;for(let i=0,j=q.length-1;i<q.length;j=i++){const a=q[i],b=q[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])h=!h}return h}
function triEm(c,p){
 const x=(p[0]-c.ox)*128,y=(p[1]-c.oy)*128,t=c.xy
 for(let i=0;i<t.length;i+=6){
  const a=(t[i+2]-t[i])*(y-t[i+1])-(t[i+3]-t[i+1])*(x-t[i]),b=(t[i+4]-t[i+2])*(y-t[i+3])-(t[i+5]-t[i+3])*(x-t[i+2]),d=(t[i]-t[i+4])*(y-t[i+5])-(t[i+1]-t[i+5])*(x-t[i+4])
  if((a>=0&&b>=0&&d>=0)||(a<=0&&b<=0&&d<=0))return i
 }
 return -1
}
function chaoEm(p){
 const k=chaveDe(...p),g=gramas.get(k);if(g){const i=triEm(g,p);if(i>=0)return {camada:g,i,nome:'Grama'}}
 for(const c of setores.get(k)||[]){const i=triEm(c,p);if(i>=0)return {camada:c,i,nome:CORES[c.cor]?.[0]||'Piso'}}
 return null
}
function pisoItemEm(p){for(let i=itens.length;i--;){const m=itens[i];if(m.t==='piso'&&dentro(p,m.pts))return m;if(m.t==='malha')for(let j=0;j<m.pts.length;j+=3)if(dentro(p,m.pts.slice(j,j+3)))return m}return null}
function casaEm(p){
 const [i,j]=chaveDe(...p).split('_').map(Number);let melhor=null
 for(let x=i-1;x<=i+1;x++)for(let y=j-1;y<=j+1;y++){const k=x+'_'+y;abrirRegionais(k);for(const s of casas.get(k)||[])if(dentro(p,s.p)&&(!melhor||s.h>melhor.h))melhor=s}
 return melhor
}
function maisPerto(mapa,p,raio){const [i,j]=chaveDe(...p).split('_').map(Number);let m=null,d=raio;for(let x=i-1;x<=i+1;x++)for(let y=j-1;y<=j+1;y++)for(const a of mapa.get(x+'_'+y)||[]){const e=Math.hypot(a.p[0]-p[0],a.p[1]-p[1]);if(e<d){d=e;m=a}}return m}
function rumoDaRua(p){
 const [i,j]=chaveDe(...p).split('_').map(Number);let d=35,r=0
 for(let x=i-1;x<=i+1;x++)for(let y=j-1;y<=j+1;y++)for(const [a,b] of viasPorSetor.get(x+'_'+y)||[]){
  const vx=b[0]-a[0],vy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*vx+(p[1]-a[1])*vy)/(vx*vx+vy*vy||1))),e=Math.hypot(a[0]+vx*t-p[0],a[1]+vy*t-p[1])
  if(e<d){d=e;r=Math.atan2(vy,vx)}
 }
 return r
}
// Junta os triângulos vizinhos do mesmo piso, a partir do ponto tocado.
function trecho(inicio,p,raio=110,maximo=4000){
 const cor=inicio.camada.cor,fonte=cor==='grama'?k=>[gramas.get(k)].filter(Boolean):k=>(setores.get(k)||[]).filter(c=>c.cor===cor)
 const arestas=new Map(),tris=[],[i0,j0]=chaveDe(...p).split('_').map(Number);let primeiro=-1
 for(let x=i0-1;x<=i0+1;x++)for(let y=j0-1;y<=j0+1;y++)for(const c of fonte(x+'_'+y))for(let i=0;i<c.xy.length;i+=6){
  const q=[0,2,4].map(e=>[c.ox*128+c.xy[i+e],c.oy*128+c.xy[i+e+1]])
  if(Math.min(...q.map(v=>v[0]))/128>p[0]+raio||Math.max(...q.map(v=>v[0]))/128<p[0]-raio||Math.min(...q.map(v=>v[1]))/128>p[1]+raio||Math.max(...q.map(v=>v[1]))/128<p[1]-raio)continue
  const n=tris.length;if(c===inicio.camada&&i===inicio.i)primeiro=n
  tris.push(q);for(let e=0;e<3;e++){const a=q[e].join(),b=q[(e+1)%3].join();guardar(arestas,a<b?a+';'+b:b+';'+a,n)}
 }
 const visto=new Set([primeiro]),fila=[primeiro];let cortado=false
 while(fila.length){
  const q=tris[fila.pop()]
  for(let e=0;e<3;e++){const a=q[e].join(),b=q[(e+1)%3].join();for(const n of arestas.get(a<b?a+';'+b:b+';'+a))if(!visto.has(n)){if(visto.size>=maximo){cortado=true;break}visto.add(n);fila.push(n)}}
 }
 const pts=[];for(const n of visto)for(const v of tris[n]){pts.push([v[0]/128,v[1]/128]);if(Math.abs(v[0]/128-p[0])>=raio||Math.abs(v[1]/128-p[1])>=raio)cortado=true}
 return {pts,cortado}
}

// Itens e histórico
const limpo=m=>{const {g,...r}=m;return r}
const foto=()=>JSON.stringify(itens.map(limpo))
function antes(){passado.push(foto());if(passado.length>60)passado.shift();futuro=[]}
function mudou(){try{localStorage.setItem(CHAVE,exportar())}catch{dica('Este navegador não deixou salvar. Baixe o arquivo para não perder.',6000)}botoes();redesenhar()}
function botoes(){el('desfazer').disabled=!passado.length;el('refazer').disabled=!futuro.length}
function voltar(de,para){if(!de.length)return;para.push(foto());itens=JSON.parse(de.pop());escolher(null);mudou()}
function exportar(){
 const n=v=>(+v).toFixed(2),pts=l=>l.map(p=>n(p[0])+' '+n(p[1])).join(' ')
 return ['GRBMAPA 1','# Feito no editor de mapa do GRB. Coloque em dados/mapa-ajustes.txt',...itens.map(m=>m.t==='versao'?exportarVersao(m):
  m.t==='piso'?`piso ${m.piso} ${m.pts.length} ${pts(m.pts)}`:m.t==='malha'?`malha ${m.piso} ${m.pts.length/3} ${pts(m.pts)}`:
  m.t==='predio'?`predio ${n(m.x)} ${n(m.y)} ${n(m.h)}`:m.t==='arvore'?`arvore ${m.especie} ${n(m.x)} ${n(m.y)} ${n(m.h)}`:
  m.t==='nota'?`nota ${n(m.x)} ${n(m.y)} ${m.texto.replace(/\s+/g,' ')}`:m.t==='semarvore'||m.t==='semposte'?`${m.t} ${n(m.x)} ${n(m.y)}`:`${m.t} ${n(m.x)} ${n(m.y)} ${m.a.toFixed(3)}`)].join('\n')+'\n'
}
function importar(texto){
 const novo=[]
 texto.split(/\r?\n/).forEach((linha,i)=>{
  const a=linha.trim().split(/\s+/),t=a[0],erro=()=>{throw Error('Linha '+(i+1)+' não foi entendida.')},num=k=>{const v=Number(a[k]);if(a[k]===undefined||!Number.isFinite(v))erro();return v}
  if(!t||t[0]==='#')return
  if(t==='GRBMAPA'){if(a[1]!=='1')erro();return}
  if(t==='piso'||t==='malha'){if(!PISOS[a[1]])erro();const n=num(2)*(t==='malha'?3:1);if(!(n>=3&&n<=18000))erro();const p=[];for(let k=0;k<n;k++)p.push([num(3+2*k),num(4+2*k)]);novo.push({t,piso:a[1],pts:p})}
  else if(importarVersao(a,novo,num,erro));
  else if(t==='predio')novo.push({t,x:num(1),y:num(2),h:num(3)})
  else if(t==='arvore'){if(!ARVORES[a[1]])erro();novo.push({t,especie:a[1],x:num(2),y:num(3),h:num(4)})}
  else if(t==='nota')novo.push({t,x:num(1),y:num(2),texto:a.slice(3).join(' ')})
  else if(t==='semarvore'||t==='semposte')novo.push({t,x:num(1),y:num(2)})
  else if(OBJETOS[t])novo.push({t,x:num(1),y:num(2),a:num(3)})
  else erro()
 })
 return novo
}
let relogio=0
function dica(t,ms=0){el('dica').textContent=t||'';clearTimeout(relogio);if(ms)relogio=setTimeout(()=>dica(DICAS[ferramenta]||'Toque para colocar. Já fica alinhado com a rua mais próxima.'),ms)}
function usar(f){ferramenta=f;rascunho=[];escolher(null);for(const b of el('ferramentas').children)if(b.dataset)b.setAttribute('aria-pressed',b.dataset.f===f);dica(DICAS[f]||'Toque para colocar. Já fica alinhado com a rua mais próxima.');painel();redesenhar()}
function escolher(m){escolhido=m;painel();redesenhar()}
const cria=(tag,props={},...filhos)=>{const e=Object.assign(document.createElement(tag),props);e.append(...filhos);return e}
function paleta(atual,aoMudar){
 const d=cria('div',{className:'pisos'})
 for(const [k,[nome,cor]] of Object.entries(PISOS)){const i=cria('i');i.style.background=cor;const b=cria('button',{type:'button',onclick:()=>{aoMudar(k);painel()}},i,nome);b.setAttribute('aria-pressed',k===atual);d.append(b)}
 return d
}
function campoNumero(nome,valor,min,max,passo,aoMudar){const i=cria('input',{type:'number',value:valor,min,max,step:passo});i.onchange=()=>{const v=Number(i.value);if(!Number.isFinite(v)||v<min||v>max){i.value=valor;return}antes();aoMudar(v);mudou()};return cria('label',{},nome,i)}
function listaArvores(atual,aoMudar){const s=cria('select');for(const [k,v] of Object.entries(ARVORES))s.append(cria('option',{value:k,textContent:v,selected:k===atual}));s.onchange=()=>aoMudar(s.value);return cria('label',{},'Espécie',s)}
function painel(){
 const o=el('opcoes'),m=escolhido;o.replaceChildren()
 o.classList.toggle('monumento',!m&&ferramenta==='monumentos')
 if(!m&&ferramenta==='monumentos')painelMonumentos(o)
 else if(m){
  const nome=m.t==='piso'||m.t==='malha'?'Piso':m.t==='predio'?'Prédio':m.t==='arvore'?'Árvore':m.t==='nota'?'Anotação':m.t==='semarvore'?'Árvore apagada':m.t==='semposte'?'Poste apagado':OBJETOS[m.t][0]
  o.append(cria('h2',{textContent:nome}))
  if(m.piso)o.append(paleta(m.piso,k=>{antes();m.piso=k;mudou()}))
  if(OBJETOS[m.t])o.append(cria('p',{textContent:'Arraste para mover. Use a bolinha amarela para girar.'}),campoNumero('Direção (graus)',Math.round(((m.a*180/Math.PI)%360+360)%360),0,360,5,v=>m.a=v*Math.PI/180))
  if(m.t==='predio')o.append(campoNumero('Altura em metros (0 apaga)',m.h,0,200,1,v=>m.h=v))
  if(m.t==='arvore')o.append(listaArvores(m.especie,v=>{antes();m.especie=v;mudou()}),campoNumero('Altura em metros',m.h,2,30,.5,v=>m.h=v))
  if(m.t==='nota'){const t=cria('textarea',{value:m.texto,maxLength:300,placeholder:'O que precisa mudar aqui?'});t.onfocus=()=>antes();t.oninput=()=>{m.texto=t.value.replace(/\s+/g,' ');mudou()};o.append(t);if(!m.texto)setTimeout(()=>t.focus())}
  o.append(cria('button',{textContent:/^sem|predio/.test(m.t)?'Voltar ao original':'Remover',onclick:()=>remover(m)}))
 }else if(ferramenta==='trocar'||ferramenta==='desenhar')o.append(cria('h2',{textContent:'Vai virar'}),paleta(piso,k=>{piso=k;redesenhar()}))
 else if(ferramenta==='arvore')o.append(listaArvores(especie,v=>especie=v))
 if(ferramenta==='desenhar'&&rascunho.length>2)o.append(cria('button',{textContent:'Fechar área',onclick:fechar}))
 o.hidden=!o.childElementCount
}
function remover(m){antes();itens=itens.filter(i=>i!==m);escolher(null);mudou()}
function incluir(...novos){antes();itens.push(...novos);mudou()}
function fechar(){if(rascunho.length<3)return;const pts=rascunho;rascunho=[];incluir({t:'piso',piso,pts});painel();dica('Área criada.',2500)}
function itemEm(p){
 const folga=9/vista.k
 for(let i=itens.length;i--;){
  const m=itens[i];if(m.t==='piso'||m.t==='malha'||m.t==='versao')continue
  if(m.t==='predio'){const s=casaEm([m.x,m.y]);if(s&&dentro(p,s.p))return m;continue}
  const r=OBJETOS[m.t]?Math.max(OBJETOS[m.t][2],OBJETOS[m.t][3])/2:m.t==='arvore'?m.h*.28:m.t==='nota'?1:1.2
  if(Math.hypot(m.x-p[0],m.y-p[1])<r+folga)return m
 }
 return pisoItemEm(p)
}
function tocar(p){
 const f=ferramenta
 if(f==='monumentos')return tocarMonumento(p)
 if(f==='mover'){const i=itemEm(p),m=i?null:monumentoEm(p);if(m)return abrirMonumento(m.slug);escolher(i);return}
 if(f==='trocar'){
  const ja=pisoItemEm(p);if(ja){antes();ja.piso=piso;mudou();dica('Agora é '+PISOS[piso][0].toLowerCase()+'.',2500);return}
  const c=chaoEm(p);if(!c)return dica(setores.has(chaveDe(...p))?'Não há piso aqui.':'O mapa ainda está carregando. Aproxime e tente de novo.',3500)
  if(c.camada.cor===0x418c93)return dica('A água não pode ser trocada.',3500)
  const {pts,cortado}=trecho(c,p);incluir({t:'malha',piso,pts})
  dica(c.nome+' virou '+PISOS[piso][0].toLowerCase()+'.'+(cortado?' O trecho é grande: mudei só a parte perto do toque.':''),cortado?6000:3000);return
 }
 if(f==='desenhar'){
  if(rascunho.length>2&&Math.hypot(rascunho[0][0]-p[0],rascunho[0][1]-p[1])*vista.k<14)return fechar()
  if(rascunho.length<300)rascunho.push(p);painel();redesenhar();return
 }
 if(f==='arvore')return incluir({t:'arvore',especie,x:p[0],y:p[1],h:especie==='palmeira'||especie==='imperial'?10:8})
 if(f==='nota'){const m={t:'nota',x:p[0],y:p[1],texto:''};incluir(m);escolher(m);return}
 if(f==='predio'){
  const ja=itens.find(m=>m.t==='predio'&&casaEm([m.x,m.y])&&dentro(p,casaEm([m.x,m.y]).p));if(ja)return escolher(ja)
  const s=casaEm(p);if(!s)return dica('Não há prédio aqui.',2500)
  const c=dentro(s.c,s.p)?s.c:p,m={t:'predio',x:c[0],y:c[1],h:Math.min(200,s.h)};incluir(m);escolher(m);return
 }
 if(f==='apagar'){
  const m=itemEm(p);if(m)return remover(m)
  const r=Math.max(2,12/vista.k),a=maisPerto(arvores,p,r),l=maisPerto(postes,p,r)
  const alvo=l&&(!a||Math.hypot(l.p[0]-p[0],l.p[1]-p[1])<Math.hypot(a.p[0]-p[0],a.p[1]-p[1]))?['semposte',l]:a?['semarvore',a]:null
  if(!alvo)return dica('Nada para apagar aqui. Para prédios, use a ferramenta Prédio.',3500)
  if(itens.some(m=>m.t===alvo[0]&&Math.hypot(m.x-alvo[1].p[0],m.y-alvo[1].p[1])<.3))return
  return incluir({t:alvo[0],x:alvo[1].p[0],y:alvo[1].p[1]})
 }
 const a=rumoDaRua(p),q=(x,y)=>({x:p[0]+Math.cos(a)*x-Math.sin(a)*y,y:p[1]+Math.sin(a)*x+Math.cos(a)*y})
 if(f==='posto')return incluir({t:'viatura',...q(0,0),a},{t:'policial',...q(3.6,-.6),a},{t:'policial',...q(3.6,.7),a},{t:'cavalete',...q(7,-1.2),a},{t:'cavalete',...q(7,1.2),a},{t:'cone',...q(7,-2.9),a:0},{t:'cone',...q(7,2.9),a:0},{t:'cone',...q(-4,1.3),a:0})
 const m={t:f,x:p[0],y:p[1],a:f==='policial'||f==='cone'?a:a};incluir(m)
}

// Ponteiro, zoom e teclado
const dedos=new Map();let gesto=null
const local=e=>{const r=tela.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
function aproximar(f,x=largura/2,y=altura/2){const p=mundoDe(x,y);vista.k=Math.max(.035,Math.min(40,vista.k*f));vista.x=p[0]-(x-largura/2)/vista.k;vista.y=p[1]-(y-altura/2)/vista.k;redesenhar()}
tela.addEventListener('pointerdown',e=>{
 tela.setPointerCapture(e.pointerId);tela.focus({preventScroll:true});const s=local(e);dedos.set(e.pointerId,s)
 if(dedos.size===2){gesto={tipo:'pinca'};return}
 const p=mundoDe(...s);gesto={tipo:'talvez',s,vx:vista.x,vy:vista.y,botao:e.button}
 if(e.button===0&&ferramenta==='monumentos'){const levar=pegarMonumento(p);if(levar)gesto={tipo:'levar',levar,s}}
 if(e.button===0&&ferramenta==='mover'&&escolhido){
  const m=escolhido
  if(OBJETOS[m.t]){const h=alca(m);if(Math.hypot(h[0]-p[0],h[1]-p[1])*vista.k<16){gesto={tipo:'girar',m,s};return}}
  if(m.x!==undefined&&!/^sem|predio/.test(m.t)&&itemEm(p)===m)gesto={tipo:'arrastar',m,s,dx:m.x-p[0],dy:m.y-p[1]}
 }
})
tela.addEventListener('pointermove',e=>{
 const s=local(e),antesDe=dedos.get(e.pointerId);mouse=mundoDe(...s)
 if(gesto?.tipo==='pinca'&&dedos.size===2){
  const [a,b]=[...dedos.values()],d0=Math.hypot(a[0]-b[0],a[1]-b[1]),c0=[(a[0]+b[0])/2,(a[1]+b[1])/2];dedos.set(e.pointerId,s)
  const [c,d]=[...dedos.values()],c1=[(c[0]+d[0])/2,(c[1]+d[1])/2];vista.x-=(c1[0]-c0[0])/vista.k;vista.y-=(c1[1]-c0[1])/vista.k;aproximar(Math.hypot(c[0]-d[0],c[1]-d[1])/Math.max(1,d0),...c1);return
 }
 if(antesDe)dedos.set(e.pointerId,s)
 if(gesto&&dedos.size===1){
  const longe=Math.hypot(s[0]-gesto.s[0],s[1]-gesto.s[1])>(e.pointerType==='touch'?9:4)
  if(gesto.tipo==='talvez'&&longe)gesto.tipo='andar'
  if(gesto.tipo==='andar'){vista.x=gesto.vx-(s[0]-gesto.s[0])/vista.k;vista.y=gesto.vy-(s[1]-gesto.s[1])/vista.k}
  if((gesto.tipo==='arrastar'||gesto.tipo==='girar'||gesto.tipo==='levar')&&(longe||gesto.mexeu)){
   if(!gesto.mexeu){antes();gesto.mexeu=true}
   if(gesto.tipo==='levar')gesto.levar(mouse)
   else if(gesto.tipo==='girar')gesto.m.a=Math.atan2(mouse[1]-gesto.m.y,mouse[0]-gesto.m.x);else{gesto.m.x=mouse[0]+gesto.dx;gesto.m.y=mouse[1]+gesto.dy}
  }
  redesenhar()
 }else if(rascunho.length)redesenhar()
 situar()
})
function soltar(e){
 if(!dedos.delete(e.pointerId))return
 const g=gesto;if(dedos.size)return
 gesto=null
 if(g?.mexeu){mudou();painel();return}
 if(e.type==='pointerup'&&(g?.tipo==='levar'||(g?.tipo==='talvez'&&g.botao===0)))tocar(mundoDe(...local(e)))
}
tela.addEventListener('pointerup',soltar);tela.addEventListener('pointercancel',soltar)
tela.addEventListener('wheel',e=>{e.preventDefault();aproximar(Math.exp(-e.deltaY*(e.deltaMode?.05:.0016)),...local(e))},{passive:false})
let situarEm=0
function situar(){if(situarEm)return;situarEm=setTimeout(()=>{situarEm=0;if(!mouse)return;const m=pisoItemEm(mouse),c=m?null:chaoEm(mouse),s=vista.k>1?casaEm(mouse):null;el('aqui').textContent=[s?'Prédio de '+s.h+' m':m?PISOS[m.piso][0]+' (editado)':c?.nome,Math.round(mouse[0])+', '+Math.round(mouse[1])].filter(Boolean).join('   ')},60)}
addEventListener('keydown',e=>{
 if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return
 const k=e.key.toLowerCase()
 if((e.ctrlKey||e.metaKey)&&k==='z'){e.preventDefault();e.shiftKey?voltar(futuro,passado):voltar(passado,futuro)}
 else if((e.ctrlKey||e.metaKey)&&k==='y'){e.preventDefault();voltar(futuro,passado)}
 else if(e.ctrlKey||e.metaKey||e.altKey)return
 else if(k==='enter'&&rascunho.length&&e.target.tagName!=='BUTTON')fechar()
 else if(k==='backspace'&&rascunho.length){rascunho.pop();painel();redesenhar()}
 else if((k==='delete'||k==='backspace')&&ferramenta==='monumentos')apagarPeca()
 else if((k==='delete'||k==='backspace')&&escolhido)remover(escolhido)
 else if(k==='escape'){if(rascunho.length){rascunho=[];painel();redesenhar()}else if(ferramenta==='monumentos'&&mon.slug){if(mon.peca>=0)mon.peca=-1;else mon.slug=null;painel();redesenhar()}else usar('mover')}
 else if(k==='+'||k==='=')aproximar(1.4);else if(k==='-')aproximar(1/1.4)
 else if(k.startsWith('arrow')&&e.target===tela){e.preventDefault();const d=80/vista.k;vista.x+=k==='arrowright'?d:k==='arrowleft'?-d:0;vista.y+=k==='arrowdown'?d:k==='arrowup'?-d:0;redesenhar()}
})
el('mais').onclick=()=>aproximar(1.5);el('menos').onclick=()=>aproximar(1/1.5)
el('desfazer').onclick=()=>voltar(passado,futuro);el('refazer').onclick=()=>voltar(futuro,passado)
const semAcento=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
el('busca').onsubmit=e=>{e.preventDefault();const q=semAcento(el('onde').value.trim());if(!q)return;const nomes=[...lugares.keys()],n=nomes.find(k=>semAcento(k)===q)||nomes.find(k=>semAcento(k).includes(q));if(!n)return dica('Não achei esse lugar.',3000);const mm=monumentos.find(m=>m.nome===n);if(mm){el('onde').value=n;return abrirMonumento(mm.slug,true)}[vista.x,vista.y]=lugares.get(n);vista.k=Math.max(vista.k,2.6);el('onde').value=n;dica(n,2500);redesenhar()}
el('onde').onchange=()=>{if(lugares.has(el('onde').value))el('busca').requestSubmit()}
el('baixar').onclick=()=>{const a=cria('a',{href:URL.createObjectURL(new Blob([exportar()],{type:'text/plain'})),download:'mapa-ajustes.txt'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);dica('Coloque o arquivo na pasta dados do jogo.',6000)}
// Aberto por web/editor.py, o botão grava direto em dados/mapa-ajustes.txt.
if(/^(127\.0\.0\.1|localhost)$/.test(location.hostname))fetch('salvar-mapa').then(r=>{el('salvar').hidden=r.status!==204}).catch(()=>{})
el('salvar').onclick=async()=>{try{const r=await fetch('salvar-mapa',{method:'POST',headers:{'Origem-Editor':'1'},body:exportar()});if(!r.ok)throw Error(r.status);dica('Salvo. O jogo já abre com este mapa.',4000)}catch{dica('Não consegui salvar. Use Baixar.',5000)}}
el('copiar').onclick=async()=>{try{await navigator.clipboard.writeText(exportar());dica('Mapa copiado como texto.',3000)}catch{dica('Não consegui copiar. Use Baixar.',4000)}}
el('abrir').onclick=()=>el('arquivo').click()
el('arquivo').onchange=async()=>{const f=el('arquivo').files[0];el('arquivo').value='';if(!f)return;try{const novo=importar(await f.text());antes();itens=novo;escolher(null);mudou();dica(novo.length+' itens abertos.',3000)}catch(e){dica(e.message,6000)}}
function testar(noite){mudou();open('index.html?testar='+vista.x.toFixed(1)+','+vista.y.toFixed(1)+(noite?'&noite':''),'_blank')}
el('testar').onclick=()=>testar(false);el('testarNoite').onclick=()=>testar(true)
for(const f of FERRAMENTAS){if(!f){el('ferramentas').append(cria('hr'));continue}const i=cria('i');i.style.background=f[2];const b=cria('button',{type:'button',onclick:()=>usar(f[0])},i,f[1]);b.dataset.f=f[0];el('ferramentas').append(b)}
new ResizeObserver(redesenhar).observe(tela)

async function iniciar(){
 let salvo='';try{salvo=localStorage.getItem(CHAVE)||''}catch{}
 try{itens=importar(salvo||await baixar('dados/mapa-ajustes.txt','text'))}catch(e){if(salvo)dica('O mapa salvo tem um erro. '+e.message,8000)}
 botoes();usar('mover');dica('Carregando o mapa…')
 try{
  const [t,g,c]=await Promise.all([baixar('dados/inicio.bin'),baixar('dados/grama.bin'),baixar('dados/cidade.txt','text')])
  lerTerreno(t);lerGrama(g);lerCidade(c)
  await carregarMonumentos().catch(e=>{console.error(e);dica('Não consegui abrir a lista de monumentos.',6000)});painel()
  el('lugares').append(...[...lugares.keys()].sort((a,b)=>a.localeCompare(b,'pt')).slice(0,4000).map(n=>cria('option',{value:n})))
  dica(DICAS.mover);redesenhar()
  lerRegionais(await baixar('osm/edificacoes.bin'));redesenhar();window.editorPronto=true
 }catch(e){console.error(e);dica('Não consegui carregar o mapa. Atualize a página para tentar de novo.')}
}
iniciar()
