'use strict'
// Monumentos no editor de mapa: onde cada um fica e as versões que a pessoa vai criando.
// Carregado antes de editor.js e usa o mapa, os itens e o histórico de lá.
let monumentos=[],lugaresFixos=[]
const mon={slug:null,n:1,peca:-1,filtro:''}
const FORMAS={bloco:['Bloco',2,2,2],cilindro:['Coluna',1,1,3],telhado4:['Telhado de 4 águas',5,4,1.2],telhado2:['Telhado de 2 águas',5,4,1.2],piramide:['Pirâmide',2,2,2],esfera:['Esfera',1.5,1.5,1.5],porta:['Porta',1.2,0,2.2],janela:['Janela',1,0,1.4]}
const PAREDES={liso:'Cor lisa',reboco:'Reboco',concreto:'Concreto',pedra:'Pedra cinza','pedra-clara':'Pedra clara',granito:'Granito',azulejo:'Azulejo',madeira:'Madeira',telha:'Telha'}
const PORTAS={'porta-colonial':'Colonial','porta-gotica':'Gótica','porta-vinho':'Vinho'}
const JANELAS={'janela-colonial':'Colonial','janela-gotica':'Gótica',vitral:'Vitral',rosacea:'Rosácea'}
const materiaisDe=f=>f==='porta'?PORTAS:f==='janela'?JANELAS:PAREDES
const doSlug=s=>monumentos.find(m=>m.slug===s)
const versoesDe=s=>itens.filter(i=>i.t==='versao'&&i.slug===s).sort((a,b)=>a.n-b.n)
const versaoN=(s,n)=>itens.find(i=>i.t==='versao'&&i.slug===s&&i.n===n)
const emUso=s=>versoesDe(s).find(v=>v.uso)
const originalDe=m=>({x:m.x,y:m.y,giro:m.giro,escala:1,modelo:'original',pecas:[]})
const estadoDe=(m,n)=>versaoN(m.slug,n)||originalDe(m)
// O que aparece no mapa: a versão aberta no painel ou a que o jogo usa.
const mostrado=m=>m.slug===mon.slug?estadoDe(m,mon.n):emUso(m.slug)||originalDe(m)
const editavel=()=>mon.slug?versaoN(mon.slug,mon.n):null
function paraMundo(v,x,y){const a=v.giro*Math.PI/180,c=Math.cos(a),s=Math.sin(a);return [v.x+(c*x-s*y)*v.escala,v.y+(s*x+c*y)*v.escala]}
function paraLocal(v,p){const a=v.giro*Math.PI/180,c=Math.cos(a),s=Math.sin(a),x=(p[0]-v.x)/v.escala,y=(p[1]-v.y)/v.escala;return [c*x+s*y,-s*x+c*y]}
const contornoDe=(m,v)=>v.modelo==='nenhum'?[]:(m.modelos.find(k=>k.nome===v.modelo)||m.modelos[0]).contorno
function naForma(q,x,y,folga=0){
 if(q.tipo==='circ')return Math.hypot(x-q.x,y-q.y)<=q.r+folga
 return Math.abs(x-q.x)<=q.l/2+folga&&Math.abs(y-q.y)<=q.w/2+folga
}
function naPeca(q,x,y,folga){
 const a=q.giro*Math.PI/180,dx=x-q.x,dy=y-q.y,u=Math.cos(a)*dx+Math.sin(a)*dy,w=-Math.sin(a)*dx+Math.cos(a)*dy
 return q.f==='cilindro'||q.f==='esfera'?Math.hypot(u,w)<=Math.max(q.l,q.w)/2+folga:Math.abs(u)<=q.l/2+folga&&Math.abs(w)<=q.w/2+folga
}
function monumentoEm(p){
 const folga=11/vista.k;let melhor=null,d=1e9
 for(const m of monumentos){
  const v=mostrado(m),[x,y]=paraLocal(v,p),e=Math.hypot(p[0]-v.x,p[1]-v.y)
  if((e<folga||contornoDe(m,v).some(q=>naForma(q,x,y))||v.pecas.some(q=>naPeca(q,x,y,0)))&&e<d){d=e;melhor=m}
 }
 return melhor
}
function pecaEm(v,p){const [x,y]=paraLocal(v,p),folga=6/vista.k/v.escala;for(let i=v.pecas.length;i--;)if(naPeca(v.pecas[i],x,y,folga))return i;return -1}
function alcaMonumento(v){const r=34/vista.k+raioDe(v),a=(v.giro+90)*Math.PI/180;return [v.x+Math.cos(a)*r,v.y+Math.sin(a)*r]}
function raioDe(v){
 const m=doSlug(v.slug||mon.slug);let r=1.5
 for(const q of contornoDe(m,v))r=Math.max(r,q.tipo==='circ'?Math.abs(q.y)+q.r:Math.abs(q.y)+q.w/2)
 return Math.min(r*v.escala,90/vista.k+2)
}

// Texto que o jogo lê
function exportarVersao(v){
 const n=x=>(+x).toFixed(2),nome=v.nome.replace(/\s+/g,' ').trim()||'Versão '+v.n
 return [`versao ${v.slug} ${v.n} ${v.uso?1:0} ${n(v.x)} ${n(v.y)} ${n(v.giro)} ${n(v.escala)} ${v.modelo} ${nome}`,
  ...(v.obs?.trim()?['obs '+v.obs.replace(/\s+/g,' ').trim()]:[]),
  ...v.pecas.map(q=>`peca ${q.f} ${n(q.x)} ${n(q.y)} ${n(q.z)} ${n(q.l)} ${n(q.w)} ${n(q.h)} ${n(q.giro)} ${q.cor} ${q.mat}`)].join('\n')
}
// Devolve false quando a linha não é de monumento. Os limites são os mesmos de mapa_ajustes.h.
function importarVersao(a,novo,num,erro){
 const t=a[0],ultimo=novo.at(-1),entre=(k,i,f)=>{const v=num(k);if(v<i||v>f)erro();return v}
 if(t==='versao'){
  if(!/^[a-z0-9-]+$/.test(a[1]||'')||!/^[01]$/.test(a[3]||'')||!/^[a-z0-9-]+$/.test(a[8]||''))erro()
  const v={t,slug:a[1],n:entre(2,2,9999),uso:a[3]==='1',x:entre(4,-29999,29999),y:entre(5,-29999,29999),giro:entre(6,-3600,3600),escala:entre(7,.1,10),modelo:a[8],nome:a.slice(9).join(' '),obs:'',pecas:[]}
  if(!Number.isInteger(v.n)||novo.some(o=>o.t==='versao'&&o.slug===v.slug&&(o.n===v.n||(o.uso&&v.uso))))erro()
  novo.push(v);return true
 }
 if(t==='obs'){if(ultimo?.t!=='versao')erro();ultimo.obs=a.slice(1).join(' ');return true}
 if(t==='peca'){
  if(ultimo?.t!=='versao'||ultimo.pecas.length>=400||!FORMAS[a[1]]||!/^[0-9a-f]{6}$/i.test(a[9]||'')||!/^[a-z-]+$/.test(a[10]||''))erro()
  ultimo.pecas.push({f:a[1],x:entre(2,-500,500),y:entre(3,-500,500),z:entre(4,-20,300),l:entre(5,.02,300),w:entre(6,0,300),h:entre(7,.02,300),giro:entre(8,-3600,3600),cor:a[9].toLowerCase(),mat:a[10]});return true
 }
 return false
}

// Desenho
function tracar(c,m,v,forte,tracejado){
 const px=1/vista.k/v.escala
 c.save();c.translate(v.x,v.y);c.rotate(v.giro*Math.PI/180);c.scale(v.escala,v.escala)
 c.lineWidth=(forte?2.2:1.3)*px;c.strokeStyle=tracejado?'#fff':forte?'#ffbe1f':'#3b2c05';c.fillStyle=forte?'#ffbe1f66':'#e0a93b55'
 if(tracejado)c.setLineDash([6*px,5*px])
 const formas=contornoDe(m,v)
 // Um caminho só para o preenchimento não escurecer onde as formas se cruzam.
 const g=new Path2D();for(const q of formas)if(q.tipo==='circ'){g.moveTo(q.x+q.r,q.y);g.arc(q.x,q.y,q.r,0,7)}else g.rect(q.x-q.l/2,q.y-q.w/2,q.l,q.w)
 if(!tracejado)c.fill(g);c.stroke(g)
 for(const [i,q] of v.pecas.entries()){
  c.save();c.translate(q.x,q.y);c.rotate(q.giro*Math.PI/180);const w=Math.max(q.w,3*px)
  c.fillStyle='#'+q.cor;c.globalAlpha=tracejado?0:.85;c.beginPath();if(q.f==='cilindro'||q.f==='esfera')c.arc(0,0,Math.max(q.l,q.w)/2,0,7);else c.rect(-q.l/2,-w/2,q.l,w);c.fill();c.globalAlpha=1
  const atual=forte&&i===mon.peca;c.strokeStyle=atual?'#fff':tracejado?'#fff':'#111';c.lineWidth=(atual?3:1)*px;c.stroke();c.restore()
 }
 c.restore()
}
function pintarMonumentos(c){
 if(!monumentos.length)return
 const ativa=ferramenta==='monumentos',px=1/vista.k
 if(vista.k>.6)for(const m of monumentos){const v=mostrado(m);if(m.slug!==mon.slug||!ativa)tracar(c,m,v,false)}
 const m=ativa&&doSlug(mon.slug)
 if(m){
  const aberto=estadoDe(m,mon.n)
  for(const v of [{...originalDe(m),n:1},...versoesDe(m.slug)])if(v.n!==mon.n)tracar(c,m,v,false,true)
  tracar(c,m,aberto,true)
  const [hx,hy]=alcaMonumento(aberto),a=(aberto.giro+90)*Math.PI/180;c.strokeStyle=c.fillStyle='#ffbe1f';c.lineWidth=1.6*px;c.beginPath();c.moveTo(aberto.x,aberto.y);c.lineTo(hx,hy);c.stroke()
  if(editavel()){c.beginPath();c.arc(hx,hy,8*px,0,7);c.fill()}else{c.beginPath();for(const [d,r] of [[0,10],[2.3,9],[-2.3,9]])c.lineTo(hx+Math.cos(a+d)*r*px,hy+Math.sin(a+d)*r*px);c.fill()}
 }
 if(!ativa&&vista.k<1)return
 // Nomes: o monumento aberto primeiro. Os outros só entram onde há espaço.
 const usados=[],z=13*px;c.font=`600 ${z}px system-ui`;c.textAlign='center';c.textBaseline='middle';c.lineJoin='round'
 const todos=[...monumentos.map(k=>({k,v:mostrado(k),nome:k.nome})),...lugaresFixos.map(k=>({k,v:k,nome:k.nome,fixo:true}))].sort((a,b)=>(b.k.slug===mon.slug&&!!mon.slug)-(a.k.slug===mon.slug&&!!mon.slug))
 for(const {v,nome,fixo,k} of todos){
  const s=telaDe([v.x,v.y]);if(s[0]<-90||s[1]<-20||s[0]>largura+90||s[1]>altura+20)continue
  if(ativa){c.beginPath();c.arc(v.x,v.y,(k.slug&&k.slug===mon.slug?7:5)*px,0,7);c.fillStyle=fixo?'#c9d3d8':emUso(k.slug)?'#5fd08a':'#ffbe1f';c.strokeStyle='#10191f';c.lineWidth=1.6*px;c.fill();c.stroke()}
  const w=c.measureText(nome).width/px/2+4,y=s[1]-17
  if(usados.some(u=>Math.abs(u[0]-s[0])<u[2]+w&&Math.abs(u[1]-y)<17))continue
  usados.push([s[0],y,w]);c.lineWidth=3.6*px;c.strokeStyle='#0d151a';c.fillStyle='#fff';c.strokeText(nome,v.x,v.y-17*px);c.fillText(nome,v.x,v.y-17*px)
 }
}

// Ações
function abrirMonumento(slug,ir){
 const m=doSlug(slug);if(!m)return
 if(ferramenta!=='monumentos')usar('monumentos')
 mon.slug=slug;mon.n=emUso(slug)?.n||1;mon.peca=-1
 if(ir){const v=mostrado(m);[vista.x,vista.y]=[v.x,v.y];vista.k=Math.max(vista.k,4)}
 painel();redesenhar()
}
function irAoLugar(l){mon.slug=null;[vista.x,vista.y]=[l.x,l.y];vista.k=Math.max(vista.k,3);painel();redesenhar();dica(l.nome+' tem um modelo próprio. Por enquanto, só dá para ver onde fica.',6000)}
function novaVersao(){
 const m=doSlug(mon.slug),base=estadoDe(m,mon.n),n=Math.max(1,...versoesDe(m.slug).map(v=>v.n))+1
 if(n>9999)return
 antes();itens.push({t:'versao',slug:m.slug,n,uso:false,x:base.x,y:base.y,giro:base.giro,escala:base.escala,modelo:base.modelo,nome:'Versão '+n,obs:'',pecas:structuredClone(base.pecas)})
 mon.n=n;mon.peca=-1;mudou();painel();dica('Versão '+n+' criada. O jogo continua com a de antes até você escolher esta.',5000)
}
function usarVersao(n){antes();for(const v of versoesDe(mon.slug))v.uso=v.n===n;mudou();painel();dica(n===1?'O jogo volta a usar o original.':'O jogo vai usar a versão '+n+'.',4000)}
function apagarVersao(){const v=editavel();if(!v)return;antes();itens=itens.filter(i=>i!==v);mon.n=1;mon.peca=-1;mudou();painel();dica('Versão apagada. Desfazer traz de volta.',4000)}
function novaPeca(f){
 const v=editavel(),m=doSlug(mon.slug);if(!v||v.pecas.length>=400)return
 const [,l,w,h]=FORMAS[f],aberta=f==='porta'||f==='janela'
 antes();v.pecas.push({f,x:0,y:+(m.visita[1]*.55).toFixed(2),z:f==='janela'?1:0,l,w,h,giro:0,cor:f.startsWith('telhado')?'a84226':aberta?'ffffff':'dedacf',mat:f.startsWith('telhado')?'telha':Object.keys(materiaisDe(f))[0]})
 mon.peca=v.pecas.length-1;mudou();painel()
}
function apagarPeca(){const v=editavel();if(!v?.pecas[mon.peca])return false;antes();v.pecas.splice(mon.peca,1);mon.peca=-1;mudou();painel();return true}
function comparar(){
 const m=doSlug(mon.slug),v=estadoDe(m,mon.n),p=paraMundo(v,...m.visita),r=Math.atan2(v.y-p[1],v.x-p[0]);mudou()
 open(`index.html?testar=${p[0].toFixed(1)},${p[1].toFixed(1)}&rumo=${r.toFixed(3)}&monumento=${m.slug}&versao=${mon.n}`,'_blank')
}
function tocarMonumento(p){
 const v=editavel();if(v){const i=pecaEm(v,p);if(i>=0){mon.peca=i;painel();redesenhar();return}}
 const m=monumentoEm(p)
 if(m&&m.slug===mon.slug){mon.peca=-1;painel();redesenhar();return}
 if(m)return abrirMonumento(m.slug)
 const l=lugaresFixos.find(k=>Math.hypot(k.x-p[0],k.y-p[1])*vista.k<12);if(l)return irAoLugar(l)
 mon.peca=-1;painel();redesenhar()
}
// Arrasto que começa em cima do monumento aberto. Fora dele, o mapa anda.
function pegarMonumento(p){
 if(!mon.slug)return null
 const m=doSlug(mon.slug),v=editavel();if(!m)return null
 if(!v)return null
 const h=alcaMonumento(v);if(Math.hypot(h[0]-p[0],h[1]-p[1])*vista.k<17)return q=>{v.giro=+((Math.atan2(q[1]-v.y,q[0]-v.x)*180/Math.PI-90+540)%360-180).toFixed(1)}
 const i=pecaEm(v,p)
 if(i>=0&&i===mon.peca){const k=v.pecas[i],o=paraLocal(v,p),dx=k.x-o[0],dy=k.y-o[1];return q=>{const l=paraLocal(v,q);k.x=+Math.max(-500,Math.min(500,l[0]+dx)).toFixed(2);k.y=+Math.max(-500,Math.min(500,l[1]+dy)).toFixed(2)}}
 if(monumentoEm(p)===m){const dx=v.x-p[0],dy=v.y-p[1];return q=>{v.x=+(q[0]+dx).toFixed(2);v.y=+(q[1]+dy).toFixed(2)}}
 return null
}
function ruaPerto(p){
 const [i,j]=chaveDe(...p).split('_').map(Number);let d=250,nome=''
 for(let x=i-1;x<=i+1;x++)for(let y=j-1;y<=j+1;y++)for(const [a,b,,n] of viasPorSetor.get(x+'_'+y)||[]){
  if(n==='-')continue
  const vx=b[0]-a[0],vy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*vx+(p[1]-a[1])*vy)/(vx*vx+vy*vy||1))),e=Math.hypot(a[0]+vx*t-p[0],a[1]+vy*t-p[1]);if(e<d){d=e;nome=n}
 }
 return nome
}

// Painel
function escolha(nome,opcoes,atual,aoMudar){const s=cria('select');for(const [k,t] of Object.entries(opcoes))s.append(cria('option',{value:k,textContent:t,selected:k===atual}));s.onchange=()=>{antes();aoMudar(s.value);mudou();painel()};return cria('label',{},nome,s)}
function botao(texto,onclick,classe=''){return cria('button',{type:'button',textContent:texto,onclick,className:classe})}
function listaMonumentos(o){
 const busca=cria('input',{type:'search',placeholder:'Procurar monumento',value:mon.filtro}),lista=cria('div',{className:'lista'})
 busca.setAttribute('aria-label','Procurar monumento')
 const encher=()=>{
  const q=semAcento(mon.filtro.trim());lista.replaceChildren()
  const todos=[...monumentos.map(m=>({m,nome:m.nome,p:mostrado(m)})),...lugaresFixos.map(l=>({l,nome:l.nome,p:l}))].filter(i=>semAcento(i.nome).includes(q)).sort((a,b)=>a.nome.localeCompare(b.nome,'pt'))
  for(const {m,l,nome,p} of todos){
   const n=m?versoesDe(m.slug).length:0,uso=m&&emUso(m.slug),rua=ruaPerto([p.x,p.y])
   const b=botao('',()=>m?abrirMonumento(m.slug,true):irAoLugar(l));b.append(cria('b',{textContent:nome}),cria('small',{textContent:[rua,l?'só localização':n?(n+1)+' versões, usa '+(uso?'a '+uso.n:'a original'):''].filter(Boolean).join(' · ')}));lista.append(b)
  }
  if(!todos.length)lista.append(cria('p',{textContent:'Nenhum monumento com esse nome.'}))
 }
 busca.oninput=()=>{mon.filtro=busca.value;encher()};encher()
 o.append(cria('h2',{textContent:'Monumentos'}),busca,lista)
}
function painelMonumentos(o){
 const m=doSlug(mon.slug);if(!m)return listaMonumentos(o)
 if(mon.n>1&&!versaoN(m.slug,mon.n)){mon.n=1;mon.peca=-1}
 const v=editavel(),e=estadoDe(m,mon.n),uso=emUso(m.slug)?.n||1
 o.append(botao('‹ Todos os monumentos',()=>{mon.slug=null;mon.peca=-1;painel();redesenhar()},'voltar'),cria('h2',{textContent:m.nome}),cria('p',{textContent:[ruaPerto([e.x,e.y]),`x ${Math.round(e.x)}, y ${Math.round(e.y)}`].filter(Boolean).join(' · ')}))
 const lista=cria('div',{className:'versoes'})
 for(const k of [{n:1,nome:'Original'},...versoesDe(m.slug)]){const b=botao('',()=>{mon.n=k.n;mon.peca=-1;painel();redesenhar()});b.append(cria('span',{textContent:(k.n>1?k.n+'. ':'')+k.nome}));if(k.n===uso)b.append(cria('em',{textContent:'no jogo'}));b.setAttribute('aria-pressed',k.n===mon.n);lista.append(b)}
 o.append(lista,botao(v?'Nova versão a partir desta':'Nova versão',novaVersao))
 if(mon.n!==uso)o.append(botao('Usar no jogo',()=>usarVersao(mon.n),'destaque'))
 o.append(botao('Comparar no jogo',comparar))
 if(!v){o.append(cria('p',{textContent:'O original não muda. Crie uma versão para mover, girar ou mexer nas peças.'}));return}
 const q=v.pecas[mon.peca]
 if(q){
  const campo=(t,k,min,max,passo=.1)=>campoNumero(t,q[k],min,max,passo,x=>{q[k]=x}),dupla=(...c)=>cria('div',{className:'dupla'},...c),aberta=q.f==='porta'||q.f==='janela',redonda=q.f==='cilindro'
  o.append(cria('h2',{textContent:'Peça: '+FORMAS[q.f][0]}))
  o.append(dupla(campo(redonda?'Diâmetro embaixo':aberta?'Largura':'Comprimento','l',.05,300),...(aberta?[]:[campo(redonda?'Diâmetro em cima':'Largura','w',redonda?0:.05,300)]),campo('Altura','h',.05,300),campo('Distância do chão','z',-20,300),campo('Giro (graus)','giro',-360,360,5)))
  if(q.f!=='esfera')o.append(escolha('Material',materiaisDe(q.f),q.mat,x=>{q.mat=x}))
  const cor=cria('input',{type:'color',value:'#'+q.cor});cor.onchange=()=>{antes();q.cor=cor.value.slice(1);mudou()};o.append(cria('label',{},'Cor',cor))
  o.append(dupla(botao('Duplicar',()=>{antes();v.pecas.push({...q,x:+(q.x+q.l+.3).toFixed(2)});mon.peca=v.pecas.length-1;mudou();painel()}),botao('Apagar peça',apagarPeca)),botao('Voltar para a versão',()=>{mon.peca=-1;painel();redesenhar()}))
  return
 }
 const nome=cria('input',{value:v.nome,maxLength:60});nome.onchange=()=>{antes();v.nome=nome.value.replace(/\s+/g,' ').trim()||'Versão '+v.n;mudou();painel()}
 const obs=cria('textarea',{value:v.obs,maxLength:300,placeholder:'O que mudou ou falta melhorar'});obs.onchange=()=>{antes();v.obs=obs.value.replace(/\s+/g,' ').trim();mudou()}
 o.append(cria('label',{},'Nome',nome),cria('label',{},'Anotação',obs),cria('p',{textContent:'Arraste no mapa para mudar de lugar. A bolinha amarela gira e fica do lado da frente.'}),
  cria('div',{className:'dupla'},campoNumero('Tamanho (1 = normal)',v.escala,.1,10,.05,x=>{v.escala=x}),campoNumero('Direção (graus)',v.giro,-360,360,5,x=>{v.giro=x})),
  escolha('Modelo',{...Object.fromEntries(m.modelos.map(k=>[k.nome,k.titulo])),nenhum:'Nenhum, só as peças'},v.modelo,x=>{v.modelo=x}))
 o.append(cria('h2',{textContent:'Peças'+(v.pecas.length?' ('+v.pecas.length+')':'')}))
 if(v.pecas.length){const l=cria('div',{className:'versoes'});v.pecas.forEach((k,i)=>{const b=botao('',()=>{mon.peca=i;painel();redesenhar()}),c=cria('i');c.style.background='#'+k.cor;b.append(c,cria('span',{textContent:FORMAS[k.f][0]+' '+(i+1)}));l.append(b)});o.append(l)}
 const nova=cria('select');nova.append(cria('option',{value:'',textContent:'Adicionar peça…'}),...Object.entries(FORMAS).map(([k,f])=>cria('option',{value:k,textContent:f[0]})));nova.setAttribute('aria-label','Adicionar peça');nova.onchange=()=>{if(nova.value)novaPeca(nova.value)}
 o.append(nova,botao('Voltar ao lugar original',()=>{antes();Object.assign(v,{x:m.x,y:m.y,giro:m.giro,escala:1});mudou();painel()}),botao('Apagar esta versão',apagarVersao))
}
async function carregarMonumentos(){
 const d=await baixar('dados/monumentos.json','json');monumentos=d.monumentos;lugaresFixos=d.fixos
 for(const m of [...monumentos,...lugaresFixos])lugares.set(m.nome,[m.x,m.y])
}
