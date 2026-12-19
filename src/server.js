'use strict';
// MAD68 Pro - serviço de iluminação em segundo plano.
// Fala com o teclado por HID, roda os efeitos, guarda a configuração e serve o painel em http://127.0.0.1:PORTA
const fs=require('fs'),path=require('path'),os=require('os'),http=require('http');
const createEngine=require('./engine.js'),{L,POS0}=require('./layout.js'),gerarPlugin=require('./plugin-gen.js');

const DATA=process.env.MAD68_DIR||path.join(process.env.APPDATA||path.join(os.homedir(),'.config'),'MAD68');
fs.mkdirSync(DATA,{recursive:true});
const CFGF=path.join(DATA,'config.json');
const VID=0x373b,PID=0x10d7;
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);
const hooks={};   // usado pelo app Electron: onState, onError, exit

let HIDLIB=null;try{HIDLIB=require('node-hid')}catch(e){log('node-hid indisponível:',e.message)}
let UIO=null,UIOok=false;try{require.resolve('uiohook-napi');UIOok=true}catch(e){}
function loadUIO(){if(UIO!==null)return UIO;try{UIO=require('uiohook-napi')}catch(e){log('uiohook-napi não carregou:',e.message);UIO=false}return UIO}
let WS=null;try{WS=require('ws')}catch(e){}

// ---------- configuração
const DEF={mode:'Onda arco-íris',col:[[255,42,109],[5,217,232],[255,200,0],[140,80,255]],dn:50,presets:{},br:100,sp:100,sn:150,dir:1,ly:'Sem camada',zn:false,fps:30,fav:[],gk:false,hid:{}};
let cfg=Object.assign({},DEF),saved={};
try{saved=JSON.parse(fs.readFileSync(CFGF,'utf8'))}catch{}
const pos=JSON.parse(JSON.stringify(POS0));
const ENV={pos,cfg,audio:null,cal:null,get sn(){return cfg.sn/100}};
const engine=createEngine(ENV),E=engine.E;
const int=(v,a,b,d)=>Number.isFinite(+v)?Math.max(a,Math.min(b,Math.round(+v))):d;
function clean(p,into){
  if('mode' in p&&E[p.mode])into.mode=p.mode;
  if('br' in p)into.br=int(p.br,5,100,100);
  if('sp' in p)into.sp=int(p.sp,10,300,100);
  if('sn' in p)into.sn=int(p.sn,50,400,150);
  if('dir' in p)into.dir=+p.dir<0?-1:1;
  if('ly' in p&&(p.ly==='Sem camada'||(E[p.ly]&&E[p.ly].cat==='Reativo')))into.ly=p.ly;
  if('zn' in p)into.zn=!!p.zn;
  if('fps' in p)into.fps=int(p.fps,10,120,30);
  if('gk' in p)into.gk=!!p.gk;
  if(Array.isArray(p.col)&&p.col.length>=2&&p.col.length<=4&&p.col.every(c=>Array.isArray(c)&&c.length===3)){const cc=p.col.map(c=>c.map(v=>int(v,0,255,0)));for(let i=cc.length;i<4;i++)cc.push((into.col&&into.col[i]||DEF.col[i]).slice());into.col=cc}
  if('dn' in p)into.dn=int(p.dn,0,100,50);
  if(p.presets&&typeof p.presets==='object'&&!Array.isArray(p.presets)){const o={};Object.keys(p.presets).slice(0,20).forEach(n=>{const q=p.presets[n];if(typeof n!=='string'||!n.trim()||n.length>24||!q||typeof q!=='object')return;const c=clean(q,{col:cfg.col});delete c.presets;o[n]=c});into.presets=o}
  if(Array.isArray(p.fav))into.fav=p.fav.filter(k=>E[k]);
  return into;
}
clean(saved,cfg);
if(saved.hid&&typeof saved.hid==='object')cfg.hid=saved.hid;
if(Array.isArray(saved.Cu)&&saved.Cu.length===240)engine.Cu.set(saved.Cu.map(v=>int(v,0,255,0)));
if(saved.pos&&typeof saved.pos==='object')for(const k in saved.pos){const q=saved.pos[k];if(Array.isArray(q)&&q.length===2)pos[k]=[int(q[0],0,15,0),int(q[1],0,4,0)]}
const ALIAS={};for(let y=0;y<4;y++)ALIAS[y*16+15]=(y+1)*16;
if(saved.alias&&typeof saved.alias==='object'){for(const k in ALIAS)delete ALIAS[k];for(const k in saved.alias){const a=int(k,0,79,-1),b=int(saved.alias[k],0,79,-1);if(a>=0&&b>=0&&a!==b)ALIAS[a]=b}}
function applyAlias(F){for(const a in ALIAS){const p=ALIAS[a]*3,q=a*3;F[q]=F[p];F[q+1]=F[p+1];F[q+2]=F[p+2]}}
const PORT=int(process.env.MAD68_PORT||saved.port,1024,65535,38680);

let svT=null;
function saveNow(){try{const tmp=CFGF+'.tmp';fs.writeFileSync(tmp,JSON.stringify(Object.assign({},cfg,{Cu:Array.from(engine.Cu),pos,alias:ALIAS,port:PORT}),null,1));fs.renameSync(tmp,CFGF)}catch(e){log('erro ao salvar:',e.message)}}
const save=()=>{clearTimeout(svT);svT=setTimeout(saveNow,500)};

// ---------- linha de comando: gerar plugin / listar interfaces
const args=process.argv.slice(2);
if(args[0]==='--plugin'){
  const dir=args[1]||process.cwd();fs.mkdirSync(dir,{recursive:true});
  const f=path.join(dir,'MadLions_MAD68_Pro.js');fs.writeFileSync(f,gerarPlugin(pos,cfg.hid&&cfg.hid.usagePage!=null?cfg.hid:null));
  console.log('Plugin gravado em',f);process.exit(0);
}
if(args[0]==='--list'){
  if(!HIDLIB){console.log('node-hid indisponível');process.exit(1)}
  HIDLIB.devices().filter(d=>d.vendorId===VID&&d.productId===PID).forEach(d=>console.log(`interface=${d.interface} usagePage=0x${d.usagePage.toString(16)} usage=0x${d.usage.toString(16)} path=${d.path}`));
  process.exit(0);
}

// ---------- teclado (HID)
let hid=null,hidPath=null,lastFull=0,hidMsg=HIDLIB?'Procurando o teclado...':'node-hid não instalado. Rode Instalar.bat.',released=false,forcePush=false,lastP=new Array(10).fill('');
const isStdKbd=d=>d.usagePage===1&&(d.usage===6||d.usage===2);
function rank(d){const h=cfg.hid||{};
  if(h.usagePage!=null&&d.usagePage===h.usagePage&&(h.usage==null||d.usage===h.usage)&&(h.interface==null||d.interface===h.interface))return 0;
  if(d.usagePage>=0xff00)return 1;if(isStdKbd(d))return 9;return 5}
const pkt=(...b)=>{const x=Buffer.alloc(33);b.forEach((v,i)=>{if(i<32)x[i+1]=v});return x};
function closeHid(msg){try{hid&&hid.close()}catch{}hid=null;hidMsg=msg}
function tryOpen(){
  if(!HIDLIB||released||hid)return;
  let cs=[];try{cs=HIDLIB.devices().filter(d=>d.vendorId===VID&&d.productId===PID)}catch(e){hidMsg='Erro ao listar HID: '+e.message;return}
  if(!cs.length){hidMsg='Teclado não encontrado. Conecte o cabo USB.';return}
  cs.sort((a,b)=>rank(a)-rank(b));
  let err='';
  for(const c of cs){
    if(isStdKbd(c)&&cs.length>1)continue;
    let d=null;
    try{d=new HIDLIB.HID(c.path);d.write(pkt(2,0x96,0));d.write(pkt(7,0x41,1,0,255,0,0,0,200));
      hid=d;hidPath=c.path;lastFull=lastMode=performance.now();lastP.fill('');hidMsg='Conectado: '+(c.product||'MAD68 Pro');
      cfg.hid={usagePage:c.usagePage,usage:c.usage,interface:c.interface};save();
      log('teclado aberto: interface',c.interface,'usagePage 0x'+c.usagePage.toString(16),'usage 0x'+c.usage.toString(16));return}
    catch(e){err=e.message;try{d&&d.close()}catch{}}
  }
  hidMsg='Não consegui abrir o teclado ('+err+'). Feche o driver da MadLions e o SignalRGB.';
}
let lastMode=0,wcur=0,kaI=0,remodeAt=0;
const MODEPKT=()=>pkt(7,0x41,1,0,255,0,0,0,200);
function sendMode(){hid.write(MODEPKT());lastMode=performance.now();lastP.fill('');push(engine.F,10)}
const q8=v=>Math.min(255,Math.round(v/4)*4);
// no máx. 4 pacotes por quadro (antes: até 10 de uma vez) e cores em passos de 4 -> menos tráfego USB, sem travadinhas nas teclas
function pk(F,i){const r=i>>1,k=(i&1)*8,s=(r*16+k)*3,b=Buffer.alloc(33);b[1]=7;b[2]=0x42;b[3]=r;b[4]=k;b[5]=8;for(let j=0;j<24;j++)b[6+j]=q8(F[s+j]);return b}
function push(F,cap){
  let w=0;cap=cap||Math.max(2,Math.min(6,Math.round((cfg.pps||360)/cfg.fps)));   // orçamento de pacotes/s: em 60 fps 6 por quadro, em 120 fps 3
  if(ENV.cal){lastP.fill('');cap=10}   // calibração: quadro inteiro sempre, pra tecla acender na hora
  for(let n=0;n<10&&w<cap;n++){
    const i=(wcur+n)%10,b=pk(F,i),key=b.subarray(6,30).toString('hex');
    if(key!==lastP[i]){hid.write(b);lastP[i]=key;w++;wcur=(i+1)%10}
  }
  if(w>0){const i=wcur%10,b=pk(F,i);hid.write(b);lastP[i]=b.subarray(6,30).toString('hex')}   // pacote extra: garante que o último alterado seja aplicado
}

// ---------- teclas globais (opcional)
let hookOn=false;const down=new Set();let KEYMAP=null;
function onKeyDown(e){const c=KEYMAP[e.keycode];if(!c)return;if(/arrow|alt|tab|^fn|meta|win/i.test(c))remodeAt=performance.now()+400;if(down.has(c))return;down.add(c);engine.key(c)}
function onKeyUp(e){const c=KEYMAP[e.keycode];if(c)down.delete(c)}
function setHook(on){
  if(on&&!loadUIO())return false;
  if(!on&&!hookOn)return true;
  try{
    if(on&&!hookOn){
      if(!KEYMAP){KEYMAP={};const nm=n=>/^[A-Z]$/.test(n)?'Key'+n:/^[0-9]$/.test(n)?'Digit'+n:({Ctrl:'ControlLeft',CtrlRight:'ControlRight',Alt:'AltLeft',Shift:'ShiftLeft',Meta:'MetaLeft'})[n]||n;
        for(const[n,c]of Object.entries(UIO.UiohookKey))if(typeof c==='number')KEYMAP[c]=nm(n)}
      UIO.uIOhook.on('keydown',onKeyDown);UIO.uIOhook.on('keyup',onKeyUp);UIO.uIOhook.start();hookOn=true;log('teclas globais ligadas');
    }else if(!on&&hookOn){UIO.uIOhook.off('keydown',onKeyDown);UIO.uIOhook.off('keyup',onKeyUp);UIO.uIOhook.stop();hookOn=false;log('teclas globais desligadas')}
    return true;
  }catch(e){log('teclas globais falharam:',e.message);hookOn=false;cfg.gk=false;return false}
}

// ---------- HTTP + WebSocket
const hostOk=h=>h===`127.0.0.1:${PORT}`||h===`localhost:${PORT}`;
const originOk=o=>!o||o===`http://127.0.0.1:${PORT}`||o===`http://localhost:${PORT}`;
const panelFile=path.join(__dirname,'panel.html');
const clients=new Set();let running=true,lastState='';
const publicState=()=>({mode:cfg.mode,col:cfg.col,dn:cfg.dn,presets:cfg.presets,br:cfg.br,sp:cfg.sp,sn:cfg.sn,dir:cfg.dir,ly:cfg.ly,zn:cfg.zn,fps:cfg.fps,fav:cfg.fav,gk:cfg.gk,gkAvailable:UIOok,running,hid:{ok:!!hid,msg:hidMsg,released}});
function bcast(obj,except){const s=JSON.stringify(obj);for(const c of clients)if(c!==except&&c.readyState===1)c.send(s)}
function bcastState(except){lastState=JSON.stringify(publicState());bcast({type:'state',state:publicState()},except);try{hooks.onState&&hooks.onState(publicState())}catch{}}
const server=http.createServer((req,res)=>{
  if(!hostOk(req.headers.host)||!originOk(req.headers.origin)){res.writeHead(403);return res.end('proibido')}
  const url=req.url.split('?')[0];
  if(req.method==='GET'&&(url==='/'||url==='/index.html')){try{const b=fs.readFileSync(panelFile);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(b)}catch(e){res.writeHead(500);return res.end('panel.html ausente')}}
  if(url==='/favicon.ico'){res.writeHead(204);return res.end()}
  if(req.method==='GET'&&url==='/plugin.js'){res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8','Content-Disposition':'attachment; filename="MadLions_MAD68_Pro.js"'});return res.end(gerarPlugin(pos,cfg.hid&&cfg.hid.usagePage!=null?cfg.hid:null))}
  if(req.method==='GET'&&url==='/api/state'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(publicState()))}
  if(req.method==='POST'&&url==='/api/release'){released=true;closeHid('Liberado para outro programa.');bcastState();res.writeHead(200);return res.end('ok')}
  if(req.method==='POST'&&url==='/api/reconnect'){released=false;tryOpen();bcastState();res.writeHead(200);return res.end('ok')}
  if(req.method==='POST'&&url==='/api/quit'){res.writeHead(200);res.end('ok');return shutdown()}
  res.writeHead(404);res.end('não encontrado');
});
if(WS){
  const wss=new WS.WebSocketServer({noServer:true,maxPayload:65536});
  server.on('upgrade',(req,sock,head)=>{
    if(req.url!=='/ws'||!hostOk(req.headers.host)||!originOk(req.headers.origin)){sock.write('HTTP/1.1 403 Forbidden\r\n\r\n');return sock.destroy()}
    wss.handleUpgrade(req,sock,head,ws=>wss.emit('connection',ws))});
  wss.on('connection',ws=>{
    clients.add(ws);
    ws.send(JSON.stringify({type:'init',meta:engine.meta,layout:L,pos,cu:Array.from(engine.Cu),state:publicState()}));
    ws.on('message',d=>{let m;try{m=JSON.parse(d.toString())}catch{return}if(m&&typeof m==='object')onMsg(ws,m)});
    ws.on('close',()=>clients.delete(ws));ws.on('error',()=>clients.delete(ws));
  });
}
function onMsg(ws,m){
  switch(m.type){
    case 'set':{const p=m.patch||{};clean(p,cfg);if('gk' in p)setHook(cfg.gk);save();bcastState(m.echo?undefined:ws);break}
    case 'cu':if(Array.isArray(m.data)&&m.data.length===240){engine.Cu.set(m.data.map(v=>int(v,0,255,0)));save()}break;
    case 'pos':if(m.alias&&typeof m.alias==='object'){for(const k in ALIAS)delete ALIAS[k];for(const k in m.alias){const a=int(k,0,79,-1),b=int(m.alias[k],0,79,-1);if(a>=0&&b>=0&&a!==b)ALIAS[a]=b}}if(m.pos&&typeof m.pos==='object'){const n={};for(const k of Object.keys(m.pos)){const q=m.pos[k];if(/^[A-Za-z0-9]+$/.test(k)&&Array.isArray(q)&&q.length===2)n[k]=[int(q[0],0,15,0),int(q[1],0,4,0)]}
      Object.keys(pos).forEach(k=>delete pos[k]);Object.assign(pos,n);ENV.cal=null;save();bcast({type:'pos',pos},ws)}break;
    case 'resetpos':Object.keys(pos).forEach(k=>delete pos[k]);Object.assign(pos,JSON.parse(JSON.stringify(POS0)));save();bcast({type:'pos',pos});break;
    case 'cal':ENV.cal=m.idx==null?null:{idx:int(m.idx,0,79,0)};break;
    case 'key':if(!hookOn&&typeof m.code==='string')engine.key(m.code);break;
    case 'audio':if(Array.isArray(m.b)&&m.b.length===16){const keep=ENV.audio&&ENV.audio.beat;ENV.audio={b:Float32Array.from(m.b.map(Number)),bass:+m.bass||0,beat:!!m.beat||!!keep,w:Array.isArray(m.w)?m.w.slice(0,16).map(Number):new Array(16).fill(128),t:performance.now()}}break;
    case 'reconnect':released=false;tryOpen();bcastState();break;
    case 'release':released=true;closeHid('Liberado para outro programa.');bcastState();break;
    case 'run':running=!!m.on;bcastState();break;
    case 'clear':running=false;engine.F.fill(0);forcePush=true;bcastState();break;
    case 'quit':shutdown();break;
  }
}

// ---------- laço principal
let prev=performance.now(),lastWs=0;
function frame(){
  const t0=performance.now(),dt=Math.min(.1,(t0-prev)/1000)*(cfg.sp/100);prev=t0;
  if(running||ENV.cal){engine.step(dt);if(!ENV.cal)applyAlias(engine.F)}
  if(hid&&t0-lastFull>250){lastP[kaI++%10]='';lastFull=t0}
  const mh=cfg.mh==null?0:cfg.mh;
  if(hid&&((mh>0&&t0-lastMode>mh)||(remodeAt&&t0>remodeAt))){remodeAt=0;try{sendMode()}catch(e){closeHid('Erro ao enviar: '+e.message);bcastState()}}
  if(hid&&(running||ENV.cal||forcePush)){try{push(engine.F);forcePush=false}catch(e){closeHid('Erro ao enviar: '+e.message);bcastState()}}
  if(clients.size&&t0-lastWs>=33){lastWs=t0;const b=Buffer.from(engine.F.buffer,engine.F.byteOffset,240);for(const c of clients)if(c.readyState===1)c.send(b,{binary:true})}
  setTimeout(frame,Math.max(1,1000/cfg.fps-(performance.now()-t0)));
}
setInterval(()=>{
  if(hid&&HIDLIB){let present=true;try{present=HIDLIB.devices().some(d=>d.vendorId===VID&&d.productId===PID&&d.path===hidPath)}catch{}if(!present){closeHid('Teclado desconectado.');bcastState()}}
  if(!hid&&!released){const was=hidMsg;tryOpen();if(hid||was!==hidMsg)bcastState()}
},3000);

function shutdown(){log('encerrando');saveNow();try{setHook(false)}catch{}try{hid&&hid.close()}catch{}setTimeout(()=>(hooks.exit||process.exit)(0),100)}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
process.on('uncaughtException',e=>{log('erro:',e.stack||e.message)});

function start(onListen){
  server.on('error',e=>{
    if(hooks.onError)return hooks.onError(e);
    if(e.code==='EADDRINUSE'){log(`já existe um serviço rodando na porta ${PORT}.`);process.exit(0)}
    log('erro no servidor:',e.message);process.exit(1)});
  server.listen(PORT,'127.0.0.1',()=>{
    log(`MAD68 pronto em http://127.0.0.1:${PORT}  (config: ${CFGF})`);
    if(cfg.gk)setHook(true);
    tryOpen();frame();bcastState();
    onListen&&onListen();
  });
}
function release(){released=true;closeHid('Liberado para outro programa.');bcastState()}
function reconnect(){released=false;tryOpen();bcastState()}
function pluginTo(dir){fs.mkdirSync(dir,{recursive:true});const f=path.join(dir,'MadLions_MAD68_Pro.js');fs.writeFileSync(f,gerarPlugin(pos,cfg.hid&&cfg.hid.usagePage!=null?cfg.hid:null));return f}
if(require.main===module)start();
else module.exports={start,shutdown,saveNow,release,reconnect,pluginTo,state:publicState,hooks,PORT,DATA};
