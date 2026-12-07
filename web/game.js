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
let renderer, scene, camera, sun, localAvatar;
let session = null, players = new Map(), remoteAvatars = new Map();
let botMatch = null;
let typed = '', joyX = 0, joyY = 0, pointerId = null;
let syncing = false, lastSync = 0, serverRemaining = 180000, lastFrame = performance.now();
let matchEnded = false, myAlive = true, hintDismissed = false;
const keys = new Set();
const obstacles = [];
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
  const wall=mat(team==='blue'?0x8ac7dc:0xd9a096);
  box(4.3,2.8,4.1,wall,x,1.4,z);
  box(4.9,.45,4.7,materials.dark,x,3.02,z);
  box(.95,1.7,.07,materials.wood,x,1,z+2.1);
  box(.7,.7,.08,materials.white,x-1.2,1.8,z+2.1);
  obstacles.push({x,z,r:3.05});
}
function buildWorld() {
  scene=new THREE.Scene();scene.background=new THREE.Color(0x9ccced);scene.fog=new THREE.Fog(0x9ccced,26,76);
  scene.add(new THREE.HemisphereLight(0xe4f5ff,0x5f805e,2.0));
  sun=new THREE.DirectionalLight(0xfff0c4,2.4);sun.position.set(-9,19,12);sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);sun.shadow.camera.left=-30;sun.shadow.camera.right=30;sun.shadow.camera.top=30;sun.shadow.camera.bottom=-30;
  sun.shadow.normalBias=.04;scene.add(sun);
  const tileGeom=new THREE.BoxGeometry(2,.22,2);
  const tileMat=new THREE.MeshLambertMaterial({vertexColors:false});
  const ground=new THREE.InstancedMesh(tileGeom,tileMat,24*24);
  ground.receiveShadow=true;
  const dummy=new THREE.Object3D();const shades=[0x7eba73,0x80c177,0x75b66c,0x84c47b,0x71b268];
  for(let z=0;z<24;z++)for(let x=0;x<24;x++){
    const index=z*24+x;
    dummy.position.set(-23+x*2,-.13,-23+z*2);dummy.updateMatrix();ground.setMatrixAt(index,dummy.matrix);
    const nearRoad=Math.abs(-23+x*2)<3 || Math.abs(-23+z*2)<3;
    ground.setColorAt(index,new THREE.Color(nearRoad?(index%4===0?0xb6ba8f:0xc4c39a):shades[(x*7+z*11+x*z)%shades.length]));
  }
  ground.instanceMatrix.needsUpdate=true;scene.add(ground);
  const edge=mat(0x506e63);
  box(49,1.3,.7,edge,0,.55,-24.5);box(49,1.3,.7,edge,0,.55,24.5);
  box(.7,1.3,49,edge,-24.5,.55,0);box(.7,1.3,49,edge,24.5,.55,0);
  const stone=mat(0xd9c89d), gold=mat(0xffd669);
  box(5.6,.32,5.6,stone,0,.03,0);
  box(1.1,2.2,1.1,gold,0,1.1,0);
  box(2,.35,2,materials.dark,0,2.3,0);
  obstacles.push({x:0,z:0,r:1.45});
  addHouse(-16,16,'blue');addHouse(16,-16,'red');
  addHouse(16,16,'blue');addHouse(-16,-16,'red');
  for(let i=0;i<31;i++){
    const angle=i*2.39996, r=7+(i*13%15);
    const x=Math.cos(angle)*r,z=Math.sin(angle)*r;
    if(Math.abs(x)<5 || Math.abs(z)<5 || obstacles.some(o=>Math.hypot(x-o.x,z-o.z)<4.3))continue;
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
  camera=new THREE.PerspectiveCamera(58,innerWidth/innerHeight,.1,100);
  camera.position.set(0,8,28);camera.lookAt(0,1,16);
  renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.6));renderer.setSize(innerWidth,innerHeight);
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  sceneHost.appendChild(renderer.domElement);
  addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
}
function canMove(x,z){return Math.abs(x)<23.1&&Math.abs(z)<23.1&&!obstacles.some(o=>Math.hypot(x-o.x,z-o.z)<o.r+.42);}
function setTyped(value){typed=value.slice(0,2);answerText.textContent=typed||'NHẬP SỐ';answerText.parentElement.classList.toggle('empty',!typed);}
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
      localAvatar.root.visible=Boolean(row.alive);
      changeNumber(localAvatar,row.number);
      continue;
    }
    let avatar=remoteAvatars.get(row.id);
    if(!avatar){avatar=createAvatar(row.team,row.name,row.number);avatar.root.position.set(row.x,0,row.z);remoteAvatars.set(row.id,avatar);}
    avatar.destX=row.x;avatar.destZ=row.z;avatar.destRot=row.rot;
    avatar.root.visible=Boolean(row.alive);changeNumber(avatar,row.number);
  }
  for(const [id,avatar] of remoteAvatars)if(!seen.has(id)){scene.remove(avatar.root);remoteAvatars.delete(id);players.delete(id);}
}
async function syncLoop(){
  if(!session||session.mode==='bot'||matchEnded)return;
  if(syncing)return;
  syncing=true;
  try{
    const state=await api('sync',{code:session.code,id:session.id,token:session.token,x:session.x,z:session.z,rot:session.rot});
    updateHud(state);if(session)syncPlayers(state.players);
  }catch(err){showFeedback(err.message||'MẤT KẾT NỐI');}
  finally{syncing=false;if(session&&session.mode!=='bot'&&!matchEnded)setTimeout(syncLoop,300);}
}
function botNumber(){return 10+Math.floor(Math.random()*90);}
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
  session={mode:'bot',code:'BOT',id:'you',team:'blue',x:0,z:17,rot:Math.PI,number:botNumber()};
  localAvatar=createAvatar('blue',name,session.number,true);
  localAvatar.root.position.set(session.x,0,session.z);
  const player={id:session.id,name,team:'blue',x:session.x,z:session.z,rot:session.rot,number:session.number,alive:1,dead_at:0};
  players.set(player.id,player);
  const initial=[
    {team:'blue',x:-4,z:15},{team:'blue',x:4,z:15},
    {team:'red',x:-4,z:-13},{team:'red',x:0,z:-16},{team:'red',x:4,z:-13},
  ];
  const bots=initial.map((spot,index)=>{
    const row={id:`bot-${index}`,name:`Máy ${spot.team==='blue'?'Xanh':'Đỏ'} ${spot.team==='blue'?index+1:index-1}`,team:spot.team,x:spot.x,z:spot.z,rot:spot.team==='blue'?Math.PI:0,number:botNumber(),alive:1,dead_at:0,cooldown:2+Math.random()*3,spawnX:spot.x,spawnZ:spot.z};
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
  player.x=session.x;player.z=session.z;player.rot=session.rot;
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
    const targets=[...players.values()].filter(other=>other.team!==bot.team&&other.alive);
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
    session={...data,mode:'online',rot:data.team==='blue'?Math.PI:0};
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
  return [...players.values()].filter(p=>p.id!==session.id&&p.team!==session.team&&p.alive&&(number===null||p.number===number))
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
    showFeedback('HẠ GỤC BOT! +1 CHO ĐỘI');updateBotHud(performance.now());return;
  }
  try{await api('attack',{code:session.code,id:session.id,token:session.token,targetId:target.id,number});showFeedback('HẠ GỤC! +1 CHO ĐỘI');syncLoop();}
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
  session=null;botMatch=null;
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
joystick.addEventListener('pointerdown',event=>{if(!session)return;pointerId=event.pointerId;joystick.setPointerCapture(pointerId);updateJoystick(event);});
joystick.addEventListener('pointermove',event=>{if(event.pointerId===pointerId)updateJoystick(event);});
joystick.addEventListener('pointerup',event=>{if(event.pointerId===pointerId)resetJoystick();});
joystick.addEventListener('pointercancel',resetJoystick);
document.querySelectorAll('[data-digit]').forEach(button=>button.addEventListener('click',()=>{if(!session)return;if(typed.length<2)setTyped(typed+button.dataset.digit);}));
$('keyDelete').addEventListener('click',()=>setTyped(typed.slice(0,-1)));
$('clearButton').addEventListener('click',()=>setTyped(typed.slice(0,-1)));
$('attackButton').addEventListener('click',attack);
$('createButton').addEventListener('click',()=>enterRoom('create'));
$('botButton').addEventListener('click',startBotGame);
$('joinButton').addEventListener('click',()=>enterRoom('join'));
$('joinInput').addEventListener('keydown',event=>{if(event.key==='Enter')enterRoom('join');});
$('roomCodeButton').addEventListener('click',async()=>{if(!session)return;if(session.mode==='bot'){showFeedback('ĐANG CHƠI VỚI MÁY');return;}try{await navigator.clipboard.writeText(session.code);showFeedback('ĐÃ SAO CHÉP MÃ PHÒNG!');}catch{showFeedback(`MÃ PHÒNG: ${session.code}`);}});
document.addEventListener('keydown',event=>{
  if(document.activeElement?.tagName==='INPUT')return;
  if(['w','a','s','d','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();keys.add(event.key.toLowerCase());}
  else if(event.key>='0'&&event.key<='9'){if(typed.length<2)setTyped(typed+event.key);}
  else if(event.key==='Backspace'){event.preventDefault();setTyped(typed.slice(0,-1));}
  else if(event.key==='Enter'){event.preventDefault();attack();}
});
document.addEventListener('keyup',event=>keys.delete(event.key.toLowerCase()));
addEventListener('blur',()=>{keys.clear();resetJoystick();});

function drawMinimap(){
  const c=mapCtx;c.clearRect(0,0,112,112);
  c.fillStyle='#689d6b';c.fillRect(5,5,102,102);
  c.fillStyle='#b4b58d';c.fillRect(53,5,7,102);c.fillRect(5,53,102,7);
  c.strokeStyle='#dcebc9';c.lineWidth=2;c.strokeRect(5,5,102,102);
  for(const o of obstacles){c.fillStyle='#315f46';c.fillRect(56+o.x*2.1-2,56+o.z*2.1-2,4,4);}
  for(const p of players.values()){
    if(!p.alive)continue;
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
  if(session?.mode==='bot')advanceBots(dt,time);
  if(session&&localAvatar){
    let dx=joyX+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0);
    let dz=joyY+(keys.has('s')||keys.has('arrowdown')?1:0)-(keys.has('w')||keys.has('arrowup')?1:0);
    const len=Math.hypot(dx,dz);if(len>1){dx/=len;dz/=len;}
    if(myAlive&&len>.05&&!matchEnded){
      const step=6.4*dt;
      if(canMove(session.x+dx*step,session.z))session.x+=dx*step;
      if(canMove(session.x,session.z+dz*step))session.z+=dz*step;
      session.rot=Math.atan2(dx,dz);
      localAvatar.walk+=dt*11;
      if(!hintDismissed){hintDismissed=true;$('centerHint').classList.add('hidden');}
    }else localAvatar.walk=0;
    localAvatar.root.position.set(session.x,0,session.z);
    localAvatar.body.rotation.y=session.rot;
    const swing=Math.sin(localAvatar.walk)*.48;
    localAvatar.leftLeg.rotation.x=swing;localAvatar.rightLeg.rotation.x=-swing;
    localAvatar.leftArm.rotation.x=-swing;localAvatar.rightArm.rotation.x=swing;
    const desired=new THREE.Vector3(session.x,7.4,session.z+9.7);
    camera.position.lerp(desired,Math.min(1,dt*5));
    camera.lookAt(session.x,1.65,session.z-3.1);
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
