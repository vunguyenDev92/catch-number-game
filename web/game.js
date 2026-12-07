import * as THREE from './three.module.js';

const $ = id => document.getElementById(id);
const sceneHost = $('scene3d');
const overlay = $('overlay');
const answerText = $('answerText');
const targetCard = $('targetCard');
const targetName = $('targetName');
const targetDistance = $('targetDistance');
const feedbackEl = $('feedback');
const joystick = $('joystick');
const joystickKnob = $('joystickKnob');
const minimap = $('minimap');
const mapCtx = minimap.getContext('2d');
const blue = 0x319fe0, red = 0xea6e68;
const worldSize = 48;
let renderer, scene, camera, sun, localAvatar, windmillRotor;
let session = null, players = new Map(), remoteAvatars = new Map();
let botMatch = null;
let typed = '', joyX = 0, joyY = 0, pointerId = null;
let syncing = false, lastSync = 0, serverRemaining = 180000, lastFrame = performance.now();
let matchEnded = false, myAlive = true, hintDismissed = false;
let binocularActive = false, sprintActive = false, paused = false, jumpStarted = 0, lastPhotoAt = 0;
const photos = [];
let photoIndex = 0;
const keys = new Set();
const obstacles = [];
const solidRects = [], houses = [];
let lastMapDraw = 0, lastTargetDraw = 0;

function mat(color, extra = {}) { return new THREE.MeshLambertMaterial({ color, ...extra }); }
const materials = {
  blue: mat(blue), red: mat(red), skin: mat(0xe5b18e), hair: mat(0x493b47),
  dark: mat(0x243452), white: mat(0xfff8e8), pants: mat(0x354669),
  grass: mat(0x77b66c), wood: mat(0x875b45), leaf: mat(0x4d965a),
};
function box(w, h, d, material, x=0, y=0, z=0, parent=scene) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), material);
  mesh.position.set(x,y,z); mesh.castShadow = true; mesh.receiveShadow = true;
  parent.add(mesh); return mesh;
}
function makeTextTexture(text, foreground='#253755', background='#fff6d9', width=256, height=96) {
  const canvas = document.createElement('canvas'); canvas.width=width; canvas.height=height;
  const c = canvas.getContext('2d');
  c.fillStyle = '#223452'; c.fillRect(0,0,width,height);
  c.fillStyle = background; c.fillRect(7,7,width-14,height-14);
  c.fillStyle = foreground; c.textAlign='center'; c.textBaseline='middle';
  c.font = `900 ${text.length>9?37:59}px Arial, sans-serif`;
  c.fillText(text,width/2,height/2+3,width-18);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}
function makeLabel(text, color) {
  const texture=makeTextTexture(text,'#ffffff',color,256,62);
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));
  sprite.scale.set(2.15,.53,1); sprite.position.y=3.65;
  return sprite;
}
function createAvatar(team, name, number, isLocal=false) {
  const root=new THREE.Group();
  const body=new THREE.Group(); root.add(body);
  const teamMat=team==='blue'?materials.blue:materials.red;
  box(.85,.94,.48,teamMat,0,1.42,0,body);
  box(.88,.12,.52,materials.dark,0,1.87,0,body);
  box(.48,.12,.53,materials.white,0,1.52,.29,body);
  const head=new THREE.Group(); head.position.y=2.25; body.add(head);
  box(.89,.87,.83,materials.skin,0,0,0,head);
  box(.93,.2,.87,materials.hair,0,.43,-.02,head);
  box(.15,.13,.045,materials.dark,-.21,-.11,.43,head);
  box(.15,.13,.045,materials.dark,.21,-.11,.43,head);
  box(.19,.045,.045,materials.dark,0,-.32,.43,head);
  const foreheadMat=new THREE.MeshBasicMaterial({map:makeTextTexture(String(number)),transparent:true,side:THREE.DoubleSide});
  const forehead=new THREE.Mesh(new THREE.PlaneGeometry(.61,.29),foreheadMat);
  forehead.position.set(0,.20,.429); head.add(forehead);
  const leftArm=new THREE.Group(), rightArm=new THREE.Group();
  leftArm.position.set(-.61,1.72,0); rightArm.position.set(.61,1.72,0);
  body.add(leftArm,rightArm);
  box(.27,.84,.35,teamMat,0,-.38,0,leftArm);
  box(.28,.18,.36,materials.skin,0,-.78,0,leftArm);
  box(.27,.84,.35,teamMat,0,-.38,0,rightArm);
  box(.28,.18,.36,materials.skin,0,-.78,0,rightArm);
  const leftLeg=new THREE.Group(), rightLeg=new THREE.Group();
  leftLeg.position.set(-.23,.93,0); rightLeg.position.set(.23,.93,0);
  body.add(leftLeg,rightLeg);
  box(.35,.82,.38,materials.pants,0,-.4,0,leftLeg);
  box(.37,.15,.48,materials.dark,0,-.79,.05,leftLeg);
  box(.35,.82,.38,materials.pants,0,-.4,0,rightLeg);
  box(.37,.15,.48,materials.dark,0,-.79,.05,rightLeg);
  const badgeTexture=makeTextTexture(String(number));
  const badge=new THREE.Sprite(new THREE.SpriteMaterial({map:badgeTexture,transparent:true,depthTest:false}));
  badge.scale.set(1.16,.47,1);badge.position.y=3.1;root.add(badge);
  const nameLabel=makeLabel(name,team==='blue'?'#2b90ca':'#d75e5a');root.add(nameLabel);
  const ring=new THREE.Mesh(new THREE.RingGeometry(.64,.79,24),new THREE.MeshBasicMaterial({color:team==='blue'?0x7de7ff:0xff9b91,transparent:true,opacity:.82,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.08;root.add(ring);
  if(isLocal){ring.material.color.set(0xffec80);badge.visible=false;nameLabel.visible=false;}
  scene.add(root);
  return {root,body,leftArm,rightArm,leftLeg,rightLeg,forehead,badge,number,team,walk:0};
}
function changeNumber(avatar, number) {
  if(avatar.number===number)return;
  avatar.forehead.material.map.dispose();avatar.badge.material.map.dispose();
  avatar.forehead.material.map=makeTextTexture(String(number));
  avatar.badge.material.map=makeTextTexture(String(number));
  avatar.forehead.material.needsUpdate=true;avatar.badge.material.needsUpdate=true;
  avatar.number=number;
}
function addTree(x,z) {
  const trunk=box(.55,2.4,.55,materials.wood,x,1.2,z);
  box(2.8,1.2,2.8,materials.leaf,x,2.65,z);
  box(2.1,1.1,2.1,materials.leaf,x,3.65,z);
  box(1.25,.65,1.25,materials.leaf,x,4.4,z);
  obstacles.push({x,z,r:1.03});
  return trunk;
}
function addHouse(x,z,team) {
  const wall=mat(team==='blue'?0xd6c7a5:0xe3c29d),trim=mat(0x7b543e),roofMat=mat(team==='blue'?0x526987:0x9b6455,{transparent:true,opacity:1});
  const doorSide=z>0?-1:1;
  box(5.9,.24,5.4,mat(0xbda47d),x,.09,z);
  box(5.9,3.1,.4,wall,x,1.55,z-doorSide*2.5);solidRects.push({x,z:z-doorSide*2.5,hx:2.95,hz:.2});
  for(const side of [-1,1]){
    box(.4,3.1,5.4,wall,x+side*2.75,1.55,z);solidRects.push({x:x+side*2.75,z,hx:.2,hz:2.7});
    box(2.1,3.1,.4,wall,x+side*1.9,1.55,z+doorSide*2.5);
    solidRects.push({x:x+side*1.9,z:z+doorSide*2.5,hx:1.05,hz:.2});
    box(.28,3.2,.28,trim,x+side*2.6,1.6,z+doorSide*2.53);
    box(.75,.8,.08,mat(0x8ec5de),x+side*1.8,1.83,z+doorSide*2.74);
  }
  box(1.8,.38,.48,trim,x,2.95,z+doorSide*2.52);
  box(.25,3.2,.25,trim,x-2.72,1.6,z-doorSide*2.51);
  box(.25,3.2,.25,trim,x+2.72,1.6,z-doorSide*2.51);
  const roofLeft=box(3.6,.42,6.1,roofMat,x-1.45,3.55,z);roofLeft.rotation.z=.25;
  const roofRight=box(3.6,.42,6.1,roofMat,x+1.45,3.55,z);roofRight.rotation.z=-.25;
  box(.8,1,.8,mat(0x9e6b55),x+1.5,4.2,z-1.1);
  houses.push({x,z,roofs:[roofLeft,roofRight]});
}
function insideHouse(x,z){return houses.some(h=>Math.abs(x-h.x)<2.15&&Math.abs(z-h.z)<1.9);}
function addCastle(){
  const stone=mat(0x9ba8b4),light=mat(0xb8c2c7),dark=mat(0x65778d),flag=mat(0x2f82d6);
  box(20,7,3.7,stone,0,3.5,-28);
  box(4.3,7.5,4.8,dark,-7,3.75,-26.7);box(4.3,7.5,4.8,dark,7,3.75,-26.7);
  box(4.7,8.5,4.7,stone,-11,4.25,-27);box(4.7,8.5,4.7,stone,11,4.25,-27);
  box(4.3,2.4,.18,mat(0x4c4137),0,1.2,-25.95);
  for(let x=-9;x<=9;x+=2)box(1.1,1.2,3.9,light,x,7.5,-28);
  for(const tx of [-11,11]){
    for(let i=-2;i<=2;i++)box(.85,1.15,4.9,light,tx+i*.95,8.95,-27);
    box(.16,3,.16,dark,tx,10.3,-27);
    box(1.5,.85,.1,flag,tx+.75,11.45,-27);
    box(.7,1.3,.11,mat(0x32495f),tx,5.4,-24.55);
  }
  for(const tx of [-6,6]){box(.14,3.1,.14,dark,tx,8.7,-25.95);box(1.25,2.2,.1,flag,tx,7.9,-25.75);}
}
function addWindmill(){
  const x=-20,z=-12,stone=mat(0xdac59f),wood=mat(0x87674c),cloth=mat(0xf3e6d4);
  box(4.2,5,4.2,stone,x,2.5,z);box(5,.65,5,wood,x,5.25,z);
  box(1.2,2.1,.12,wood,x,1.1,z+2.17);
  windmillRotor=new THREE.Group();windmillRotor.position.set(x,5.2,z+2.7);scene.add(windmillRotor);
  box(.45,.45,.5,wood,0,0,0,windmillRotor);
  for(let i=0;i<4;i++){
    const blade=new THREE.Group();blade.rotation.z=i*Math.PI/2;windmillRotor.add(blade);
    box(.18,3.6,.2,wood,0,1.8,0,blade);
    box(1.12,2.5,.08,cloth,0,2.15,.14,blade);
  }
}
function buildWorld() {
  scene=new THREE.Scene();scene.background=new THREE.Color(0x79b8fa);scene.fog=new THREE.Fog(0x9fcdf3,38,95);
  scene.add(new THREE.HemisphereLight(0xe4f5ff,0x5f805e,2.0));
  sun=new THREE.DirectionalLight(0xfff0c4,2.4);sun.position.set(-9,19,12);sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);sun.shadow.camera.left=-30;sun.shadow.camera.right=30;sun.shadow.camera.top=30;sun.shadow.camera.bottom=-30;
  sun.shadow.normalBias=.04;scene.add(sun);
  const tileGeom=new THREE.BoxGeometry(2,.22,2);
  const tileMat=new THREE.MeshLambertMaterial({vertexColors:false});
  const ground=new THREE.InstancedMesh(tileGeom,tileMat,24*24);
  ground.receiveShadow=true;
  const dummy=new THREE.Object3D();const shades=[0x7bc769,0x8ed276,0x76c463,0x98d77c,0x78be60];
  for(let z=0;z<24;z++)for(let x=0;x<24;x++){
    const index=z*24+x;
    dummy.position.set(-23+x*2,-.13,-23+z*2);dummy.updateMatrix();ground.setMatrixAt(index,dummy.matrix);
    const nearRoad=Math.abs(-23+x*2)<3 || Math.abs(-23+z*2)<3;
    ground.setColorAt(index,new THREE.Color(nearRoad?(index%4===0?0xb7ad93:0xd6c9a9):shades[(x*7+z*11+x*z)%shades.length]));
  }
  ground.instanceMatrix.needsUpdate=true;scene.add(ground);
  const edge=mat(0x587962);
  box(49,1.3,.7,edge,0,.55,-24.5);box(49,1.3,.7,edge,0,.55,24.5);
  box(.7,1.3,49,edge,-24.5,.55,0);box(.7,1.3,49,edge,24.5,.55,0);
  const stone=mat(0xd9c8a8), wood=mat(0x8e6747),water=mat(0x55ade0,{transparent:true,opacity:.83});
  box(4.4,.06,30,water,10,.02,-1);
  for(let i=0;i<9;i++)box(6.2,.22,.42,wood,10,.18,-2+i*.55);
  for(let i=0;i<23;i++){
    const x=((i*17)%9)-4.5,z=-22+i*2.1;
    box(.75,.05,.7,stone,x,.05,z);
  }
  box(5.6,.24,5.6,stone,0,.02,0);
  box(.6,1.3,.6,wood,0,.65,0);
  box(1.65,.25,1.65,mat(0xd6b778),0,1.45,0);
  obstacles.push({x:0,z:0,r:.9});
  addHouse(-16,16,'blue');addHouse(16,-16,'red');
  addHouse(16,16,'blue');addHouse(-16,-16,'red');
  addCastle();addWindmill();
  for(let i=0;i<31;i++){
    const angle=i*2.39996, r=7+(i*13%15);
    const x=Math.cos(angle)*r,z=Math.sin(angle)*r;
    if(Math.abs(x)<5 || Math.abs(z)<5 || houses.some(h=>Math.hypot(x-h.x,z-h.z)<6) || obstacles.some(o=>Math.hypot(x-o.x,z-o.z)<4.3))continue;
    addTree(Math.round(x),Math.round(z));
  }
  const blueFlag=mat(blue),redFlag=mat(red);
  box(.15,4,.15,materials.dark,0,2,20);box(1.55,.8,.12,blueFlag,.8,3.6,20);
  box(.15,4,.15,materials.dark,0,2,-20);box(1.55,.8,.12,redFlag,.8,3.6,-20);
  for(let i=0;i<16;i++){
    const x=(i*19%42)-21,z=(i*31%42)-21;
    if(Math.abs(x)<4||Math.abs(z)<4)continue;
    const flower=mat(i%2?0xffe27d:0xffffff);
    box(.22,.22,.22,flower,x,.13,z);
  }
  const cloud=mat(0xffffff);
  for(const [x,y,z] of [[-13,17,-36],[12,18,-32],[1,16,-42]]){
    box(4,.8,1.8,cloud,x,y,z);box(2.3,1.3,2,cloud,x-.9,y+.55,z);box(2.5,1.1,1.9,cloud,x+1,y+.45,z);
  }
  camera=new THREE.PerspectiveCamera(58,innerWidth/innerHeight,.1,100);
  camera.position.set(0,8,28);camera.lookAt(0,1,16);
  renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.6));renderer.setSize(innerWidth,innerHeight);
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  sceneHost.appendChild(renderer.domElement);
  addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
}
function canMove(x,z){return Math.abs(x)<23.1&&Math.abs(z)<23.1&&!obstacles.some(o=>Math.hypot(x-o.x,z-o.z)<o.r+.42)&&!solidRects.some(r=>Math.abs(x-r.x)<r.hx+.38&&Math.abs(z-r.z)<r.hz+.38);}
function setTyped(value){typed=value.slice(0,3);answerText.textContent=typed||'NHẬP SỐ';answerText.parentElement.classList.toggle('empty',!typed);}
function showFeedback(text){feedbackEl.textContent=text;feedbackEl.classList.remove('show');void feedbackEl.offsetWidth;feedbackEl.classList.add('show');}
async function api(path,payload){const response=await fetch(`/api/${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});const data=await response.json();if(!response.ok)throw Error(data.error||'Kết nối thất bại.');return data;}
function updateHud(state){
  $('roomCode').textContent=session.code;
  $('roomModeLabel').textContent=session.mode==='bot'?'CHẾ ĐỘ':'PHÒNG';
  $('blueScore').textContent=state.room.blue;$('redScore').textContent=state.room.red;
  serverRemaining=state.room.remaining;lastSync=Date.now();
  const active=state.players.length;
  $('playerCount').textContent=active;
  $('playerTypeLabel').textContent=session.mode==='bot'?'NHÂN VẬT':'NGƯỜI CHƠI';
  $('matchStatus').textContent=session.mode==='bot'?'CHƠI VỚI MÁY':!state.room.startedAt?'CHỜ ĐỐI THỦ':active<2?'ĐỐI THỦ RỜI PHÒNG':'ĐANG THI ĐẤU';
  if(!state.room.startedAt){$('centerHint').textContent=`MỜI BẠN BÈ: ${session.code}`;$('centerHint').classList.remove('hidden');}
  else if(!hintDismissed){$('centerHint').textContent=session.mode==='bot'?'TÌM BOT PHE ĐỎ TRÊN BẢN ĐỒ':'TÌM PHE ĐỐI THỦ TRÊN BẢN ĐỒ';}
  if(state.room.blue>=10||state.room.red>=10||state.room.remaining<=0)finishMatch(state.room);
}
function syncPlayers(rows){
  const seen=new Set();
  for(const row of rows){
    seen.add(row.id);players.set(row.id,row);
    if(row.id===session.id){
      if(!localAvatar)continue;
      if(myAlive!==Boolean(row.alive)){
        myAlive=Boolean(row.alive);$('respawn').hidden=myAlive;
        if(myAlive){session.x=row.x;session.z=row.z;showFeedback('ĐÃ HỒI SINH!');}
        else showFeedback('BẠN BỊ HẠ GỤC!');
      }
      if(Math.hypot(session.x-row.x,session.z-row.z)>3){session.x=row.x;session.z=row.z;}
      session.number=row.number;
      if(session.mode==='online'&&session.hide!==Boolean(row.hidden))applyHideState(Boolean(row.hidden));
      localAvatar.root.visible=Boolean(row.alive);
      changeNumber(localAvatar,row.number);
      continue;
    }
    let avatar=remoteAvatars.get(row.id);
    if(!avatar){avatar=createAvatar(row.team,row.name,row.number);avatar.root.position.set(row.x,0,row.z);remoteAvatars.set(row.id,avatar);}
    avatar.destX=row.x;avatar.destZ=row.z;avatar.destRot=row.rot;
    avatar.root.visible=Boolean(row.alive)&&!(row.hidden&&row.team!==session.team);changeNumber(avatar,row.number);
  }
  for(const [id,avatar] of remoteAvatars)if(!seen.has(id)){scene.remove(avatar.root);remoteAvatars.delete(id);players.delete(id);}
}
async function syncLoop(){
  if(!session||session.mode==='bot'||matchEnded)return;
  if(syncing)return;
  syncing=true;
  try{
    const state=await api('sync',{code:session.code,id:session.id,token:session.token,x:session.x,z:session.z,rot:session.rot,hide:session.hide});
    updateHud(state);if(session)syncPlayers(state.players);
  }catch(err){showFeedback(err.message||'MẤT KẾT NỐI');}
  finally{syncing=false;if(session&&session.mode!=='bot'&&!matchEnded)setTimeout(syncLoop,300);}
}
function botNumber(){return 100+Math.floor(Math.random()*900);}
function updateBotHud(time){
  if(!botMatch||!session)return;
  botMatch.lastHud=time;
  const remaining=Math.max(0,180000-(time-botMatch.startedAt));
  updateHud({room:{blue:botMatch.blue,red:botMatch.red,startedAt:botMatch.startedAt,remaining},players:[...players.values()]});
}
function startBotGame(){
  const name=$('nameInput').value.trim()||'Người chơi';
  players.clear();for(const avatar of remoteAvatars.values())scene.remove(avatar.root);remoteAvatars.clear();
  if(localAvatar)scene.remove(localAvatar.root);
  session={mode:'bot',code:'BOT',id:'you',team:'blue',x:0,z:17,rot:Math.PI,number:botNumber(),hide:false};
  resetTools();
  localAvatar=createAvatar('blue',name,session.number,true);
  localAvatar.root.position.set(session.x,0,session.z);
  const player={id:session.id,name,team:'blue',x:session.x,z:session.z,rot:session.rot,number:session.number,alive:1,hidden:0,dead_at:0};
  players.set(player.id,player);
  const initial=[
    {team:'blue',x:-4,z:15},{team:'blue',x:4,z:15},
    {team:'red',x:-4,z:-13},{team:'red',x:0,z:-16},{team:'red',x:4,z:-13},
  ];
  const bots=initial.map((spot,index)=>{
    const row={id:`bot-${index}`,name:`Máy ${spot.team==='blue'?'Xanh':'Đỏ'} ${spot.team==='blue'?index+1:index-1}`,team:spot.team,x:spot.x,z:spot.z,rot:spot.team==='blue'?Math.PI:0,number:botNumber(),alive:1,hidden:0,dead_at:0,cooldown:2+Math.random()*3,spawnX:spot.x,spawnZ:spot.z};
    players.set(row.id,row);return row;
  });
  botMatch={blue:0,red:0,startedAt:performance.now(),lastHud:0,bots};
  $('myTeam').textContent='BẠN: PHE XANH';$('myTeam').className='my-team blue';
  overlay.classList.add('hidden');matchEnded=false;myAlive=true;hintDismissed=false;$('respawn').hidden=true;
  setTyped('');syncPlayers([...players.values()]);updateBotHud(performance.now());
}
function advanceBots(dt,time){
  if(!botMatch||!session||matchEnded)return;
  const player=players.get(session.id);
  player.x=session.x;player.z=session.z;player.rot=session.rot;player.hidden=session.hide?1:0;
  if(!player.alive&&time-player.dead_at>=3500){
    player.alive=1;player.dead_at=0;player.number=botNumber();
    session.x=0;session.z=17;myAlive=true;$('respawn').hidden=true;
    localAvatar.root.visible=true;changeNumber(localAvatar,player.number);showFeedback('ĐÃ HỒI SINH!');
  }
  for(const bot of botMatch.bots){
    if(!bot.alive){
      if(time-bot.dead_at>=3500){
        bot.alive=1;bot.dead_at=0;bot.number=botNumber();bot.cooldown=2.5;
        bot.x=bot.spawnX;bot.z=bot.spawnZ;
        const avatar=remoteAvatars.get(bot.id);if(avatar){avatar.root.visible=true;changeNumber(avatar,bot.number);}
      }
      continue;
    }
    bot.cooldown-=dt;
    const targets=[...players.values()].filter(other=>other.team!==bot.team&&other.alive&&!other.hidden);
    targets.sort((a,b)=>Math.hypot(a.x-bot.x,a.z-bot.z)-Math.hypot(b.x-bot.x,b.z-bot.z));
    const target=targets[0];if(!target)continue;
    const deltaX=target.x-bot.x,deltaZ=target.z-bot.z,distance=Math.hypot(deltaX,deltaZ);
    if(distance>2.5){
      const dx=deltaX/distance,dz=deltaZ/distance,step=(bot.team==='red'?3.15:2.9)*dt;
      if(canMove(bot.x+dx*step,bot.z+dz*step)){bot.x+=dx*step;bot.z+=dz*step;}
      else{const side=bot.id.endsWith('1')?-1:1;const sx=-dz*side,sz=dx*side;
        if(canMove(bot.x+sx*step,bot.z+sz*step)){bot.x+=sx*step;bot.z+=sz*step;}}
      bot.rot=Math.atan2(dx,dz);
    }else if(bot.cooldown<=0){
      target.alive=0;target.dead_at=time;botMatch[bot.team]++;
      bot.cooldown=5+Math.random()*2;
      if(target.id===session.id){myAlive=false;$('respawn').hidden=false;localAvatar.root.visible=false;showFeedback('BẠN BỊ HẠ GỤC!');}
      else{const avatar=remoteAvatars.get(target.id);if(avatar)avatar.root.visible=false;}
    }
    const avatar=remoteAvatars.get(bot.id);
    if(avatar){avatar.destX=bot.x;avatar.destZ=bot.z;avatar.destRot=bot.rot;}
  }
  if(time-botMatch.lastHud>200)updateBotHud(time);
}
async function enterRoom(action){
  const name=$('nameInput').value.trim()||'Người chơi';
  const code=$('joinInput').value.trim().toUpperCase();
  $('formError').textContent='';
  if(action==='join'&&code.length!==6){$('formError').textContent='Nhập mã phòng gồm 6 ký tự.';return;}
  $('createButton').disabled=true;$('joinButton').disabled=true;$('botButton').disabled=true;
  try{
    const data=await api(action,{name,code});
    session={...data,mode:'online',rot:data.team==='blue'?Math.PI:0,hide:false};
    resetTools();
    botMatch=null;
    players.clear();for(const avatar of remoteAvatars.values())scene.remove(avatar.root);remoteAvatars.clear();
    if(localAvatar)scene.remove(localAvatar.root);
    localAvatar=createAvatar(data.team,name,data.number,true);
    localAvatar.root.position.set(data.x,0,data.z);
    $('myTeam').textContent=data.team==='blue'?'BẠN: PHE XANH':'BẠN: PHE ĐỎ';
    $('myTeam').className=`my-team ${data.team}`;
    $('roomCode').textContent=data.code;
    overlay.classList.add('hidden');matchEnded=false;myAlive=true;hintDismissed=false;
    setTyped('');syncLoop();
  }catch(err){$('formError').textContent=err.message||'Không thể vào phòng.';}
  finally{$('createButton').disabled=false;$('joinButton').disabled=false;$('botButton').disabled=false;}
}
function nearestEnemy(number=null){
  if(!session)return null;
  return [...players.values()].filter(p=>p.id!==session.id&&p.team!==session.team&&p.alive&&!p.hidden&&(number===null||p.number===number))
    .map(p=>({...p,distance:Math.hypot(p.x-session.x,p.z-session.z)})).sort((a,b)=>a.distance-b.distance)[0]||null;
}
async function attack(){
  if(!session||matchEnded||!myAlive)return;
  if(!typed){showFeedback('NHẬP SỐ TRÊN TRÁN!');return;}
  const number=Number(typed);setTyped('');
  const target=nearestEnemy(number);
  if(!target){showFeedback('SAI SỐ HOẶC KHÔNG THẤY ĐỐI THỦ');return;}
  if(target.distance>8){showFeedback('ĐẾN GẦN ĐỐI THỦ HƠN!');return;}
  if(session.mode==='bot'){
    const bot=players.get(target.id);
    if(!bot?.alive||!botMatch)return;
    bot.alive=0;bot.dead_at=performance.now();botMatch.blue++;
    const avatar=remoteAvatars.get(bot.id);if(avatar)avatar.root.visible=false;
    showFeedback('HẠ GỤC BOT! +1 CHO ĐỘI');setTypeOpen(false);updateBotHud(performance.now());return;
  }
  try{await api('attack',{code:session.code,id:session.id,token:session.token,targetId:target.id,number});showFeedback('HẠ GỤC! +1 CHO ĐỘI');setTypeOpen(false);syncLoop();}
  catch(err){showFeedback(err.message||'CHƯA HẠ ĐƯỢC ĐỐI THỦ');}
}
function finishMatch(room){
  if(matchEnded)return;matchEnded=true;
  const wasBot=session.mode==='bot';
  const winner=room.blue>room.red?'PHE XANH':room.red>room.blue?'PHE ĐỎ':'HÒA';
  const myWin=(session.team==='blue'&&room.blue>room.red)||(session.team==='red'&&room.red>room.blue);
  $('menuDescription').textContent=`${myWin?'CHIẾN THẮNG! ':''}${winner} ${winner==='HÒA'?'': 'THẮNG'} · Tỉ số ${room.blue} - ${room.red}. ${wasBot?'Chơi lại với máy hoặc vào phòng bạn bè!':'Tạo phòng mới để chơi tiếp!'}`;
  $('menuForm').style.display='block';
  overlay.classList.remove('hidden');
  resetTools();session=null;botMatch=null;
}
function updateJoystick(event){
  const rect=joystick.getBoundingClientRect();
  const dx=event.clientX-(rect.left+rect.width/2),dy=event.clientY-(rect.top+rect.height/2);
  const max=rect.width*.36,len=Math.hypot(dx,dy),scale=len>max?max/len:1;
  const x=dx*scale,y=dy*scale;
  joyX=x/max;joyY=y/max;
  joystickKnob.style.transform=`translate(calc(-50% + ${x}px),calc(-50% + ${y}px))`;
}
function resetJoystick(){pointerId=null;joyX=joyY=0;joystickKnob.style.transform='translate(-50%,-50%)';}
function applyHideState(value){
  if(!session)return;
  session.hide=Boolean(value);
  $('hideStatus').hidden=!session.hide;
  $('hideButton').classList.toggle('active',session.hide);
}
function toggleHide(){
  if(!session||!myAlive)return;
  if(!insideHouse(session.x,session.z)){showFeedback('VÀO TRONG NHÀ ĐỂ ẨN NẤP!');return;}
  applyHideState(!session.hide);
  showFeedback(session.hide?'ĐÃ ẨN NẤP TRONG NHÀ':'ĐÃ RỜI CHỖ ẨN');
}
function setTypeOpen(open){
  $('attackControl').hidden=!open;
  $('typeTrigger').classList.toggle('active',open);
}
function toggleBinocular(){
  if(!session||!myAlive)return;
  binocularActive=!binocularActive;
  $('binocularView').hidden=!binocularActive;
  $('binocularButton').classList.toggle('active',binocularActive);
  camera.fov=binocularActive?27:58;camera.updateProjectionMatrix();
  showFeedback(binocularActive?'ĐANG DÙNG ỐNG NHÒM':'ĐÃ CẤT ỐNG NHÒM');
}
function showPhoto(index){
  if(!photos.length){$('photoImage').removeAttribute('src');$('photoCaption').textContent='Chưa có ảnh nào. Hãy hướng máy ảnh về một nhân vật.';$('downloadPhoto').hidden=true;return;}
  photoIndex=(index+photos.length)%photos.length;
  const photo=photos[photoIndex];
  $('photoImage').src=photo.src;
  $('photoCaption').textContent=`${photo.name} · Số ${photo.number} · Ảnh ${photoIndex+1}/${photos.length}`;
  $('downloadPhoto').href=photo.src;$('downloadPhoto').hidden=false;
  $('downloadPhoto').download=`tran-dau-${photo.number}.png`;
}
function takePhoto(){
  if(!session||!myAlive)return;
  if(performance.now()-lastPhotoAt<1400){showFeedback('MÁY ẢNH ĐANG SẴN SÀNG LẠI');return;}
  const candidates=[...players.values()].filter(p=>p.id!==session.id&&p.alive&&!(p.hidden&&p.team!==session.team))
    .map(p=>{
      const point=new THREE.Vector3(p.x,2.3,p.z).project(camera);
      return {p,point,distance:Math.hypot(p.x-session.x,p.z-session.z)};
    }).filter(item=>item.distance<=(binocularActive?26:16)&&item.point.z<1&&item.point.z>-1&&Math.abs(item.point.x)<.64&&Math.abs(item.point.y)<.56)
    .sort((a,b)=>(Math.abs(a.point.x)+Math.abs(a.point.y)*.7+a.distance*.006)-(Math.abs(b.point.x)+Math.abs(b.point.y)*.7+b.distance*.006));
  const target=candidates[0];
  if(!target){showFeedback('HƯỚNG MÁY ẢNH VỀ KHUÔN MẶT!');return;}
  renderer.render(scene,camera);
  const source=renderer.domElement;
  const px=(target.point.x*.5+.5)*source.width,py=(-target.point.y*.5+.5)*source.height;
  const headTop=new THREE.Vector3(target.p.x,2.78,target.p.z).project(camera);
  const headBottom=new THREE.Vector3(target.p.x,1.83,target.p.z).project(camera);
  const headPixels=Math.abs(headTop.y-headBottom.y)*source.height/2;
  const size=Math.max(55,Math.min(190,headPixels*1.85));
  const photoCanvas=document.createElement('canvas');photoCanvas.width=320;photoCanvas.height=320;
  const context=photoCanvas.getContext('2d');
  context.drawImage(source,px-size/2,py-size*.44,size,size,0,0,320,320);
  context.fillStyle='#10233acc';context.fillRect(0,276,320,44);
  context.fillStyle='#fff';context.font='bold 23px Arial';context.fillText(`${target.p.name}  #${target.p.number}`,14,305,292);
  const src=photoCanvas.toDataURL('image/png');
  photos.push({src,name:target.p.name,number:target.p.number});
  if(photos.length>12)photos.shift();
  lastPhotoAt=performance.now();$('photoCount').textContent=`ẢNH ${photos.length}`;
  showPhoto(photos.length-1);$('photoPanel').hidden=false;
  if(session.mode==='bot')paused=true;
  showFeedback('ĐÃ CHỤP KHUÔN MẶT!');
}
function resetTools(){
  binocularActive=false;sprintActive=false;paused=false;
  $('binocularView').hidden=true;$('binocularButton').classList.remove('active');
  $('photoPanel').hidden=true;$('pausePanel').hidden=true;
  setTypeOpen(false);applyHideState(false);
  if(camera){camera.fov=58;camera.updateProjectionMatrix();}
}
joystick.addEventListener('pointerdown',event=>{if(!session)return;pointerId=event.pointerId;joystick.setPointerCapture(pointerId);updateJoystick(event);});
joystick.addEventListener('pointermove',event=>{if(event.pointerId===pointerId)updateJoystick(event);});
joystick.addEventListener('pointerup',event=>{if(event.pointerId===pointerId)resetJoystick();});
joystick.addEventListener('pointercancel',resetJoystick);
document.querySelectorAll('[data-digit]').forEach(button=>button.addEventListener('click',()=>{if(!session)return;if(typed.length<3)setTyped(typed+button.dataset.digit);}));
$('keyDelete').addEventListener('click',()=>setTyped(typed.slice(0,-1)));
$('clearButton').addEventListener('click',()=>setTyped(typed.slice(0,-1)));
$('attackButton').addEventListener('click',attack);
$('typeTrigger').addEventListener('click',()=>setTypeOpen($('attackControl').hidden));
$('closeTypeButton').addEventListener('click',()=>setTypeOpen(false));
$('cameraButton').addEventListener('click',takePhoto);
$('binocularButton').addEventListener('click',toggleBinocular);
$('hideButton').addEventListener('click',toggleHide);
$('albumButton').addEventListener('click',()=>{if(!photos.length){showFeedback('CHƯA CÓ ẢNH · DÙNG MÁY ẢNH');return;}showPhoto(photos.length-1);$('photoPanel').hidden=false;if(session?.mode==='bot')paused=true;});
$('photoClose').addEventListener('click',()=>{$('photoPanel').hidden=true;paused=false;});
$('photoPrev').addEventListener('click',()=>showPhoto(photoIndex-1));
$('photoNext').addEventListener('click',()=>showPhoto(photoIndex+1));
$('menuButton').addEventListener('click',()=>{if(!session)return;$('pausePanel').hidden=false;if(session.mode==='bot')paused=true;});
$('resumeButton').addEventListener('click',()=>{$('pausePanel').hidden=true;paused=false;});
$('leaveButton').addEventListener('click',()=>{resetTools();session=null;botMatch=null;players.clear();overlay.classList.remove('hidden');$('menuDescription').textContent='Nhìn trán, nhập số, hạ đối thủ. Chọn chế độ để vào trận!';});
$('jumpButton').addEventListener('click',()=>{if(session&&myAlive&&!session.hide)jumpStarted=performance.now();});
$('sprintButton').addEventListener('pointerdown',()=>{sprintActive=true;});
for(const eventName of ['pointerup','pointercancel','pointerleave'])$('sprintButton').addEventListener(eventName,()=>{sprintActive=false;});
$('createButton').addEventListener('click',()=>enterRoom('create'));
$('botButton').addEventListener('click',startBotGame);
$('joinButton').addEventListener('click',()=>enterRoom('join'));
$('joinInput').addEventListener('keydown',event=>{if(event.key==='Enter')enterRoom('join');});
$('roomCodeButton').addEventListener('click',async()=>{if(!session)return;if(session.mode==='bot'){showFeedback('ĐANG CHƠI VỚI MÁY');return;}try{await navigator.clipboard.writeText(session.code);showFeedback('ĐÃ SAO CHÉP MÃ PHÒNG!');}catch{showFeedback(`MÃ PHÒNG: ${session.code}`);}});
document.addEventListener('keydown',event=>{
  if(document.activeElement?.tagName==='INPUT')return;
  if(['w','a','s','d','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();keys.add(event.key.toLowerCase());}
  else if(event.key>='0'&&event.key<='9'){if(typed.length<3)setTyped(typed+event.key);}
  else if(event.key==='Backspace'){event.preventDefault();setTyped(typed.slice(0,-1));}
  else if(event.key==='Enter'){event.preventDefault();attack();}
  else if(event.key.toLowerCase()==='c')takePhoto();
  else if(event.key.toLowerCase()==='b')toggleBinocular();
  else if(event.key.toLowerCase()==='h')toggleHide();
  else if(event.key===' '){event.preventDefault();if(session&&myAlive&&!session.hide)jumpStarted=performance.now();}
  else if(event.key==='Shift')sprintActive=true;
  else if(event.key==='Escape'){setTypeOpen(false);$('photoPanel').hidden=true;$('pausePanel').hidden=true;paused=false;}
});
document.addEventListener('keyup',event=>{keys.delete(event.key.toLowerCase());if(event.key==='Shift')sprintActive=false;});
addEventListener('blur',()=>{keys.clear();resetJoystick();});

function drawMinimap(){
  const c=mapCtx;c.clearRect(0,0,112,112);
  c.fillStyle='#75b565';c.fillRect(5,5,102,102);
  c.fillStyle='#c8b99d';c.fillRect(52,5,9,102);c.fillRect(5,52,102,9);
  c.fillStyle='#58aade';c.fillRect(73,19,9,65);
  c.fillStyle='#b5875f';for(const h of houses)c.fillRect(56+h.x*2.1-5,56+h.z*2.1-5,10,10);
  c.strokeStyle='#dcebc9';c.lineWidth=2;c.strokeRect(5,5,102,102);
  for(const o of obstacles){c.fillStyle='#315f46';c.fillRect(56+o.x*2.1-2,56+o.z*2.1-2,4,4);}
  for(const p of players.values()){
    if(!p.alive||(p.hidden&&p.team!==session?.team))continue;
    c.beginPath();c.arc(56+p.x*2.1,56+p.z*2.1,p.id===session?.id?5:3.6,0,Math.PI*2);
    c.fillStyle=p.id===session?.id?'#ffeb74':p.team==='blue'?'#59c7ff':'#ff8780';c.fill();
    c.strokeStyle='#17304d';c.lineWidth=1;c.stroke();
  }
}
function drawTarget(){
  if(!session||matchEnded){targetCard.classList.remove('ready');return;}
  const enemy=nearestEnemy();
  if(!enemy){targetName.textContent='CHƯA CÓ';targetDistance.textContent='Tìm người chơi phe đối thủ';targetCard.classList.remove('ready');return;}
  targetName.textContent=`${enemy.name} · #${enemy.number}`;
  targetDistance.textContent=enemy.distance<=8?`${enemy.distance.toFixed(1)}m · TRONG TẦM`:`${enemy.distance.toFixed(1)}m · ĐẾN GẦN HƠN`;
  targetCard.classList.toggle('ready',enemy.distance<=8);
}
function frame(time){
  const dt=Math.min((time-lastFrame)/1000,.05);lastFrame=time;
  if(windmillRotor)windmillRotor.rotation.z+=dt*.38;
  if(session?.mode==='bot'){
    if(paused&&botMatch){botMatch.startedAt+=dt*1000;if(time-botMatch.lastHud>200)updateBotHud(time);}
    else advanceBots(dt,time);
  }
  if(session&&localAvatar){
    const forward=session.team==='red'?1:-1;
    let dx=joyX+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0);
    let dz=(joyY+(keys.has('s')||keys.has('arrowdown')?1:0)-(keys.has('w')||keys.has('arrowup')?1:0))*(forward===1?-1:1);
    const len=Math.hypot(dx,dz);if(len>1){dx/=len;dz/=len;}
    if(myAlive&&len>.05&&!matchEnded&&!paused){
      const step=(sprintActive||keys.has('shift')?9.1:6.4)*dt;
      if(canMove(session.x+dx*step,session.z))session.x+=dx*step;
      if(canMove(session.x,session.z+dz*step))session.z+=dz*step;
      session.rot=Math.atan2(dx,dz);
      localAvatar.walk+=dt*11;
      if(!hintDismissed){hintDismissed=true;$('centerHint').classList.add('hidden');}
    }else localAvatar.walk=0;
    if(session.hide&&!insideHouse(session.x,session.z))applyHideState(false);
    $('hideButton').classList.toggle('available',insideHouse(session.x,session.z));
    const jumpProgress=(time-jumpStarted)/650;
    const jumpY=jumpProgress>=0&&jumpProgress<=1?Math.sin(jumpProgress*Math.PI)*.82:0;
    localAvatar.root.position.set(session.x,jumpY,session.z);
    localAvatar.root.visible=myAlive&&!binocularActive;
    localAvatar.body.rotation.y=session.rot;
    const swing=Math.sin(localAvatar.walk)*.48;
    localAvatar.leftLeg.rotation.x=swing;localAvatar.rightLeg.rotation.x=-swing;
    localAvatar.leftArm.rotation.x=-swing;localAvatar.rightArm.rotation.x=swing;
    const desired=binocularActive?new THREE.Vector3(session.x,3.1,session.z-forward*1.35):new THREE.Vector3(session.x,6.5,session.z-forward*9.7);
    camera.position.lerp(desired,Math.min(1,dt*5));
    camera.lookAt(session.x,1.65,session.z+forward*(binocularActive?13:6.5));
    for(const house of houses){const nearby=Math.abs(session.x-house.x)<2.35&&Math.abs(session.z-house.z)<2.1;for(const roof of house.roofs)roof.material.opacity=nearby?0.16:1;}
    const remaining=Math.max(0,serverRemaining-(Date.now()-lastSync));
    const seconds=Math.ceil(remaining/1000);$('matchClock').textContent=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
  }
  for(const avatar of remoteAvatars.values()){
    if(avatar.destX!==undefined){
      const beforeX=avatar.root.position.x,beforeZ=avatar.root.position.z;
      avatar.root.position.x+=(avatar.destX-beforeX)*Math.min(1,dt*8);
      avatar.root.position.z+=(avatar.destZ-beforeZ)*Math.min(1,dt*8);
      avatar.body.rotation.y=avatar.destRot;
      const moving=Math.hypot(avatar.destX-beforeX,avatar.destZ-beforeZ)>.04;
      avatar.walk=moving?avatar.walk+dt*10:0;
      const swing=Math.sin(avatar.walk)*.44;
      avatar.leftLeg.rotation.x=swing;avatar.rightLeg.rotation.x=-swing;
      avatar.leftArm.rotation.x=-swing;avatar.rightArm.rotation.x=swing;
    }
  }
  if(time-lastMapDraw>150){drawMinimap();lastMapDraw=time;}
  if(time-lastTargetDraw>180){drawTarget();lastTargetDraw=time;}
  renderer.render(scene,camera);
  requestAnimationFrame(frame);
}
try{buildWorld();requestAnimationFrame(frame);}catch(err){console.error(err);$('formError').textContent='Thiết bị này chưa hỗ trợ WebGL để chạy game 3D.';}
