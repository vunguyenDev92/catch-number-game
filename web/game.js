import * as THREE from './three.module.js';

const $ = id => document.getElementById(id);
const sceneHost = $('scene3d');
const overlay = $('overlay');
const answerText = $('answerText');
const feedbackEl = $('feedback');
const joystick = $('joystick');
const joystickKnob = $('joystickKnob');
const minimap = $('minimap');
const mapCtx = minimap.getContext('2d');
const blue = 0x319fe0, red = 0xea6e68;
const worldSize = 96, matchDuration = 300000, scoreToWin = 20, capturesToWin = 3;
const flagBases = {blue:{x:-10,z:39},red:{x:10,z:-39}};
let renderer, scene, camera, sun, localAvatar, windmillRotor;
let session = null, players = new Map(), remoteAvatars = new Map();
let botMatch = null;
let selectedRule = 'numbers', flagStates = null, previousFlagStates = null;
const flagVisuals = {};
let typed = '', joyX = 0, joyY = 0, pointerId = null;
let syncing = false, matchEndAt = 0, matchStartedAt = null, lastFrame = performance.now();
let lastLobbyState = null;
let roomRequestPending = false;
let lobbyActionPending = false;
let matchEnded = false, myAlive = true, hintDismissed = false;
let killerViewId = null, deathStartedAt = -Infinity, deathSequenceStartedAt = -Infinity, deathFacing = 0;
const deathRevealDelay = 1000, respawnDuration = 5000;
let wrongAttempts = 0;
let binocularActive = false, sprintActive = false, paused = false, jumpStarted = -1000, lastPhotoAt = 0;
const sprintPointers = new Set();
let viewYaw = Math.PI, viewPitch = 0, lookPointerId = null, lookX = 0, lookY = 0;
let cameraGroundY = 0, landingDip = 0, wasAirborne = false;
let waterMaterial = null, wasInWater = false, lastSplashAt = 0;
const splashParticles=[];
const splashGeometry=new THREE.BoxGeometry(.13,.13,.13);
const inventory = {camera:false,binocular:false};
const pickupVisuals = new Map();
let pickupItems = new Map(), pickupPending = false, lastPickupCheck = 0, serverClockOffset = 0;
const photos = [];
let photoIndex = 0;
const keys = new Set();
const obstacles = [];
const solidRects = [], houses = [];
const mapLandmarks = [];
// Keep these pads aligned with the server's room spawn pads.
const spawnPads = {
  blue: [{x:0,z:37},{x:-36,z:35},{x:36,z:35},{x:-20,z:15},{x:20,z:15},{x:0,z:10}],
  red: [{x:-36,z:-37},{x:36,z:-37},{x:0,z:-18},{x:-23,z:-18},{x:23,z:-18},{x:-39,z:-8}],
};
const elevationZones = [
  {x:-37,z:17,rx:13,rz:15,h:4.1},{x:36,z:18,rx:13,rz:15,h:3.8},
  {x:-36,z:-20,rx:13,rz:13,h:3.5},{x:41,z:-37,rx:11,rz:12,h:4.4},
  {x:-17,z:3,rx:10,rz:11,h:2.9},{x:20,z:3,rx:10,rz:10,h:3.1},
];
const terrainClearings = [
  ...[-16,16].flatMap(x=>[-16,16].map(z=>({x,z,r:6.2}))),
  ...[-30,30].flatMap(x=>[-31,31].map(z=>({x,z,r:6.2}))),
  {x:0,z:-28,r:14},{x:-20,z:-12,r:6.5},
  ...[[-38,5],[38,-5],[26,38],[-26,-38]].map(([x,z])=>({x,z,r:5.2})),
  ...[[-29,-4],[29,4],[-11,-39],[17,39]].map(([x,z])=>({x,z,r:5.3})),
  ...[[-10,27],[20,-26],[-29,14],[29,-14]].map(([x,z])=>({x,z,r:5.2})),
  ...Object.values(flagBases).map(({x,z})=>({x,z,r:4.6})),
  ...Object.values(spawnPads).flat().map(({x,z})=>({x,z,r:4.5})),
];
function smooth01(value){const t=Math.max(0,Math.min(1,value));return t*t*(3-2*t);}
const bridgeCenters = [-24,0,24];
function riverFootprint(x,z){return Math.abs(x-10)<2.2&&Math.abs(z)<35.5;}
function onBridge(x,z){return Math.abs(x-10)<3.05&&bridgeCenters.some(center=>Math.abs(z-center)<2.2);}
function inRiver(x,z){return riverFootprint(x,z)&&!onBridge(x,z);}
function groundSurfaceHeight(x,z){return onBridge(x,z)?.49:terrainHeight(x,z);}
function terrainHeight(x,z){
  const cx=-47+2*Math.max(0,Math.min(47,Math.floor((x+48)/2)));
  const cz=-47+2*Math.max(0,Math.min(47,Math.floor((z+48)/2)));
  if(riverFootprint(cx,cz))return -.62;
  let height=0;
  for(const hill of elevationZones){
    const distance=Math.hypot((cx-hill.x)/hill.rx,(cz-hill.z)/hill.rz);
    height+=hill.h*smooth01(1-distance);
  }
  let open=smooth01((Math.abs(cx)-4.4)/3);
  if(Math.abs(cx)<37)open*=smooth01((Math.min(Math.abs(cz-24),Math.abs(cz+24))-2.7)/3);
  if(Math.abs(cz)<37)open*=smooth01((Math.abs(cx-10)-5.5)/4);
  for(const clearing of terrainClearings)open*=smooth01((Math.hypot(cx-clearing.x,cz-clearing.z)-clearing.r)/3);
  return Math.round(Math.max(0,height*open)*2.5)/2.5;
}
const pickupSpawns = [
  {id:'camera-1',type:'camera',x:-4,z:36},{id:'camera-2',type:'camera',x:25,z:28},
  {id:'camera-3',type:'camera',x:-35,z:22},{id:'camera-4',type:'camera',x:3,z:7},
  {id:'camera-5',type:'camera',x:29,z:-12},{id:'camera-6',type:'camera',x:-27,z:-27},
  {id:'binocular-1',type:'binocular',x:5,z:40},{id:'binocular-2',type:'binocular',x:-25,z:8},
  {id:'binocular-3',type:'binocular',x:36,z:14},{id:'binocular-4',type:'binocular',x:-4,z:-6},
  {id:'binocular-5',type:'binocular',x:21,z:-37},{id:'binocular-6',type:'binocular',x:-34,z:-20},
];
let lastMapDraw = 0;
let navigation = null;

const materialCache=new Map();
function mat(color, extra = {}) {
  if(extra.transparent||extra.opacity!==undefined)return new THREE.MeshLambertMaterial({color,...extra});
  const key=`${color}:${extra.map?.uuid||''}`;
  if(!materialCache.has(key))materialCache.set(key,new THREE.MeshLambertMaterial({color,...extra}));
  return materialCache.get(key);
}
const textureCache = new Map();
function pixelTexture(kind, repeatX=1, repeatY=1) {
  const key=`${kind}:${repeatX}:${repeatY}`;
  if(textureCache.has(key))return textureCache.get(key);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
  const c=canvas.getContext('2d');
  const hash=(x,y,s=0)=>{let n=(x*374761393+y*668265263+s*1442695041)|0;n=(n^(n>>>13))*1274126177;return ((n^(n>>>16))>>>0)/4294967295;};
  const rect=(color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
  const palettes={grass:['#79bc55','#8dca60','#6ead4d','#9bcf70','#b4d87a'],dirt:['#92724c','#a38255','#7b5d42','#b09263'],plaster:['#e1d3ad','#e8d9b9','#cdbd9b','#f0dfbf'],leaf:['#3c8745','#4b9b4b','#5aa453','#6caf57','#397a44'],wood:['#9b7048','#805b3b','#b38558','#725034'],water:['#4aabdf','#65c1e9','#3c9dd5','#9cdef2']};
  if(kind==='stone'||kind==='cobble'){
    rect(kind==='stone'?'#687988':'#858d86',0,0,64,64);
    const height=kind==='stone'?12:10;
    for(let row=0;row<Math.ceil(64/height);row++){
      let x=-(row%2)*12,y=row*height;
      while(x<64){const w=(kind==='stone'?20:14)+Math.floor(hash(x,row,2)*11);const shades=kind==='stone'?['#aebac1','#94a5b1','#bec6c1','#8799a7','#a6b3bc']:['#c6c4b1','#adb8b0','#d5d1bd','#a6afa6'];
        rect(shades[Math.floor(hash(x,row,4)*shades.length)],x+1,y+1,w-2,height-2);
        rect('#ffffff29',x+2,y+1,w-4,1);rect('#33455235',x+1,y+height-2,w-2,1);x+=w;
      }
    }
  }else if(kind==='roof'){
    rect('#53667d',0,0,64,64);
    for(let row=0;row<8;row++)for(let col=-1;col<7;col++){
      const x=col*12-(row%2)*6,y=row*8;
      const shades=['#607c99','#526b88','#7590a5','#465f7e','#8ba1ad'];
      rect(shades[Math.floor(hash(col,row,6)*shades.length)],x+1,y+1,11,7);
      rect('#d8e5de55',x+1,y+1,11,1);
    }
  }else{
    const colors=palettes[kind]||palettes.grass;
    rect(colors[0],0,0,64,64);
    for(let y=0;y<64;y+=4)for(let x=0;x<64;x+=4){
      if(hash(x,y,kind.length)>.32)rect(colors[Math.floor(hash(x,y,kind.length+1)*colors.length)],x,y,kind==='grass'?3:4,kind==='grass'?2:4);
    }
    if(kind==='wood')for(let x=0;x<64;x+=13){rect('#49392475',x,0,2,64);for(let y=5;y<64;y+=17)rect('#d5aa6b88',x+4,y,5,1);}
    if(kind==='grass')for(let i=0;i<30;i++){const x=Math.floor(hash(i,2,9)*64),y=Math.floor(hash(i,3,9)*64);rect(i%4?'#d1e88a':'#e9d48a',x,y,1,2);}
    if(kind==='plaster')for(let i=0;i<36;i++){const x=Math.floor(hash(i,4,8)*64),y=Math.floor(hash(i,6,8)*64);rect('#9d8c7755',x,y,2,1);}
    if(kind==='water')for(let i=0;i<12;i++){const x=Math.floor(hash(i,7,8)*64),y=Math.floor(hash(i,8,8)*64);rect('#d1f6ff99',x,y,8+Math.floor(hash(i,9,8)*8),1);}
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.magFilter=THREE.NearestFilter;texture.minFilter=THREE.NearestMipmapNearestFilter;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(repeatX,repeatY);textureCache.set(key,texture);return texture;
}
const materials = {
  blue: mat(blue), red: mat(red), skin: mat(0xe5b18e), hair: mat(0x493b47),
  dark: mat(0x243452), white: mat(0xfff8e8), pants: mat(0x354669),
  grass: mat(0xffffff,{map:pixelTexture('grass')}), wood: mat(0xffffff,{map:pixelTexture('wood')}), leaf: mat(0xffffff,{map:pixelTexture('leaf')}),
};
const cubeGeometry=new THREE.BoxGeometry(1,1,1);
function box(w, h, d, material, x=0, y=0, z=0, parent=scene) {
  const mesh = new THREE.Mesh(cubeGeometry, material);
  mesh.position.set(x,y,z);mesh.scale.set(w,h,d); mesh.castShadow = w*h*d>.055; mesh.receiveShadow = true;
  parent.add(mesh); return mesh;
}
function batchStaticBoxes(){
  const roofs=new Set(houses.flatMap(h=>h.roofs)),groups=new Map();
  for(const mesh of scene.children){
    if(!mesh.isMesh||mesh.isInstancedMesh||mesh.geometry!==cubeGeometry||roofs.has(mesh)||mesh.material.transparent)continue;
    const key=`${mesh.material.uuid}:${mesh.castShadow}:${mesh.receiveShadow}`;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(mesh);
  }
  for(const meshes of groups.values()){
    if(meshes.length<2)continue;
    const batch=new THREE.InstancedMesh(cubeGeometry,meshes[0].material,meshes.length);
    batch.castShadow=meshes[0].castShadow;batch.receiveShadow=meshes[0].receiveShadow;
    for(let i=0;i<meshes.length;i++){meshes[i].updateMatrix();batch.setMatrixAt(i,meshes[i].matrix);scene.remove(meshes[i]);}
    batch.instanceMatrix.needsUpdate=true;scene.add(batch);
  }
}
function makeTextTexture(text, width=256, height=96) {
  const canvas = document.createElement('canvas'); canvas.width=width; canvas.height=height;
  const c = canvas.getContext('2d');
  c.fillStyle='#263b56';c.fillRect(0,0,width,height);
  c.fillStyle='#fff4d8';c.fillRect(7,7,width-14,height-14);
  c.textAlign='center'; c.textBaseline='middle';
  c.font = '900 72px Arial, sans-serif';
  c.fillStyle='#223452';c.fillText(text,width/2,height/2+3,width-20);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}
function createAvatar(team, name, number, isLocal=false) {
  const root=new THREE.Group();
  const body=new THREE.Group(); root.add(body);
  const teamMat=team==='blue'?materials.blue:materials.red;
  box(.85,.94,.48,teamMat,0,1.42,0,body);
  box(.89,.13,.53,mat(team==='blue'?0x83caff:0xffa29b),0,1.77,0,body);
  box(.66,.28,.07,mat(team==='blue'?0x1c77c0:0xbf4853),0,1.82,-.29,body);
  box(.42,.12,.08,materials.white,0,1.48,-.29,body);
  box(.88,.12,.52,materials.dark,0,1.87,0,body);
  box(.48,.12,.53,materials.white,0,1.52,.29,body);
  box(.38,.17,.035,mat(team==='blue'?0x197ac3:0xc7444d),0,1.29,.263,body);
  box(.09,.34,.03,materials.white,-.39,1.42,.255,body);
  box(.09,.34,.03,materials.white,.39,1.42,.255,body);
  box(.13,.13,.035,mat(0xffd76f),.2,1.58,.27,body);
  const head=new THREE.Group(); head.position.y=2.25; body.add(head);
  box(.89,.87,.83,materials.skin,0,0,0,head);
  box(.93,.2,.87,materials.hair,0,.43,-.02,head);
  box(.98,.12,.94,materials.hair,0,.51,.05,head);
  box(.12,.15,.06,mat(0xffffff),-.21,-.10,.457,head);
  box(.12,.15,.06,mat(0xffffff),.21,-.10,.457,head);
  box(.07,.11,.045,materials.dark,-.21,-.11,.495,head);
  box(.07,.11,.045,materials.dark,.21,-.11,.495,head);
  box(.19,.045,.045,materials.dark,0,-.32,.43,head);
  const foreheadMat=new THREE.MeshBasicMaterial({map:makeTextTexture(String(number)),transparent:true,side:THREE.FrontSide,depthWrite:false});
  const forehead=new THREE.Mesh(new THREE.PlaneGeometry(.68,.27),foreheadMat);
  forehead.position.set(0,.17,.425); head.add(forehead);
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
  box(.39,.19,.52,materials.white,0,-.79,.05,leftLeg);
  box(.35,.82,.38,materials.pants,0,-.4,0,rightLeg);
  box(.39,.19,.52,materials.white,0,-.79,.05,rightLeg);
  const ring=new THREE.Mesh(new THREE.RingGeometry(.64,.79,24),new THREE.MeshBasicMaterial({color:team==='blue'?0x7de7ff:0xff9b91,transparent:true,opacity:.82,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.08;root.add(ring);
  if(isLocal)ring.material.color.set(0xffec80);
  scene.add(root);
  return {root,body,leftArm,rightArm,leftLeg,rightLeg,forehead,number,team,walk:0};
}
function changeNumber(avatar, number) {
  if(avatar.number===number)return;
  avatar.forehead.material.map.dispose();
  avatar.forehead.material.map=makeTextTexture(String(number));
  avatar.forehead.material.needsUpdate=true;
  avatar.number=number;
}
const pickupTextures = {};
function createPickupVisual(item){
  const root=new THREE.Group();root.position.set(item.x,terrainHeight(item.x,item.z),item.z);
  const color=item.type==='camera'?0xffd65d:0x73d7ff;
  const ring=new THREE.Mesh(new THREE.RingGeometry(.55,.78,28),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.82,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.09;root.add(ring);
  if(!pickupTextures[item.type])pickupTextures[item.type]=new THREE.TextureLoader().load(item.type==='camera'?'/assets/camera.png':'/assets/binoculars.png');
  const icon=new THREE.Sprite(new THREE.SpriteMaterial({map:pickupTextures[item.type],transparent:true,depthWrite:false}));
  icon.scale.set(1.5,1.5,1);root.add(icon);
  scene.add(root);
  return {root,icon,ring,active:false,dropStarted:0,retryAt:0};
}
function clearPickups(){
  for(const visual of pickupVisuals.values())scene.remove(visual.root);
  pickupVisuals.clear();pickupItems=new Map();pickupPending=false;
}
function updatePickups(items,serverTime=Date.now()){
  serverClockOffset=serverTime-Date.now();
  for(const item of items){
    pickupItems.set(item.id,item);
    if(!pickupVisuals.has(item.id))pickupVisuals.set(item.id,createPickupVisual(item));
  }
}
function updateInventoryUI(){
  for(const type of ['camera','binocular']){
    const button=$(type==='camera'?'cameraButton':'binocularButton');
    button.classList.toggle('locked',!inventory[type]);
    button.setAttribute('aria-label',inventory[type]?(type==='camera'?'Chụp khuôn mặt đối thủ':'Dùng ống nhòm'):(type==='camera'?'Tìm và nhặt máy ảnh trên bản đồ':'Tìm và nhặt ống nhòm trên bản đồ'));
  }
  $('quickCamera').hidden=!inventory.camera;
}
function animatePickups(time){
  const currentTime=Date.now()+serverClockOffset;
  for(const [id,item] of pickupItems){
    const visual=pickupVisuals.get(id);if(!visual)continue;
    const available=item.availableAt<=currentTime;
    if(available&&!visual.active){visual.active=true;visual.dropStarted=time;}
    if(!available)visual.active=false;
    visual.root.visible=Boolean(session)&&available;
    if(available){
      const elapsed=Math.max(0,(time-visual.dropStarted)/1000);
      visual.icon.position.y=.9+Math.max(0,5.5-9.8*elapsed*elapsed*.5)+Math.sin(time*.003+item.x)*.09;
      visual.ring.material.opacity=.58+Math.sin(time*.005+item.z)*.22;
    }
  }
}
async function collectNearbyPickup(time){
  if(!session||session.inLobby||!myAlive||pickupPending||time-lastPickupCheck<150)return;
  lastPickupCheck=time;
  const currentTime=Date.now()+serverClockOffset;
  const item=[...pickupItems.values()].find(row=>{
    const visual=pickupVisuals.get(row.id);
    return !inventory[row.type]&&row.availableAt<=currentTime&&visual&&time>=visual.retryAt&&Math.hypot(session.x-row.x,session.z-row.z)<2.4;
  });
  if(!item)return;
  pickupPending=true;
  const activeSession=session,previousAvailableAt=item.availableAt;
  item.availableAt=Date.now()+30000;inventory[item.type]=true;updateInventoryUI();
  showFeedback(item.type==='camera'?'ĐÃ NHẶT MÁY ẢNH · NHẤN CHỤP BÊN PHẢI':'ĐÃ NHẶT ỐNG NHÒM!');
  try{
    if(session.mode==='online'){
      const result=await api('pickup',{code:session.code,id:session.id,token:session.token,itemId:item.id,x:session.x,z:session.z});
      if(session!==activeSession)return;
      item.availableAt=result.availableAt;
    }
  }catch(err){
    if(session===activeSession){
      item.availableAt=previousAvailableAt;inventory[item.type]=false;updateInventoryUI();
      const visual=pickupVisuals.get(item.id);if(visual)visual.retryAt=performance.now()+600;
      showFeedback(err.message||'CHƯA NHẶT ĐƯỢC VẬT PHẨM');
    }
  }finally{pickupPending=false;}
}
function addTree(x,z) {
  const y=terrainHeight(x,z);
  const trunk=box(.62,3.1,.62,materials.wood,x,1.55+y,z);
  const tones=[mat(0xd8f0bb,{map:pixelTexture('leaf')}),mat(0xb9e39e,{map:pixelTexture('leaf')}),mat(0xe4f1b9,{map:pixelTexture('leaf')})];
  box(.36,.34,2.2,materials.wood,x,2.48+y,z);
  box(2.9,1.2,2.8,tones[0],x,3.08+y,z);
  box(2.5,1,2.8,tones[1],x-.52,3.63+y,z+.28);
  box(2.4,1,2.2,tones[2],x+.62,3.55+y,z-.24);
  box(2.4,.8,2.4,tones[0],x,4.27+y,z);
  box(1.45,.6,1.55,tones[1],x+.1,4.88+y,z-.12);
  box(.6,.18,.55,mat(0x699a42),x+.82,2.41+y,z+.88);
  obstacles.push({x,z,r:1.03});
  return trunk;
}
function addHouse(x,z,team) {
  const wall=mat(team==='blue'?0xfffbec:0xffe8d2,{map:pixelTexture('plaster',2,1)});
  const trim=mat(0x8f6544,{map:pixelTexture('wood')});
  const stone=mat(0xffffff,{map:pixelTexture('stone',2,1)});
  const roofMat=mat(team==='blue'?0xffffff:0xe9a79b,{map:pixelTexture('roof',2,2),transparent:true,opacity:1});
  const glass=mat(0x9de2ff),dark=mat(0x453d34);
  const doorSide=z>0?-1:1;
  box(5.9,.25,5.4,stone,x,.09,z);
  box(6,.38,5.5,stone,x,.32,z);
  box(5.9,3.1,.4,wall,x,1.55,z-doorSide*2.5);solidRects.push({x,z:z-doorSide*2.5,hx:2.95,hz:.2});
  for(const side of [-1,1]){
    box(.4,3.1,5.4,wall,x+side*2.75,1.55,z);solidRects.push({x:x+side*2.75,z,hx:.2,hz:2.7});
    box(2.1,3.1,.4,wall,x+side*1.9,1.55,z+doorSide*2.5);
    solidRects.push({x:x+side*1.9,z:z+doorSide*2.5,hx:1.05,hz:.2});
    box(.28,3.4,.28,trim,x+side*2.6,1.72,z+doorSide*2.53);
    box(.91,.92,.09,dark,x+side*1.8,1.86,z+doorSide*2.74);
    box(.72,.72,.1,glass,x+side*1.8,1.86,z+doorSide*2.8);
    box(.11,.77,.12,trim,x+side*1.8,1.86,z+doorSide*2.87);
    box(.76,.11,.12,trim,x+side*1.8,1.86,z+doorSide*2.87);
    box(.98,.17,.36,stone,x+side*1.8,1.35,z+doorSide*2.78);
    box(.12,3.1,.12,trim,x+side*2.53,1.55,z-doorSide*2.55);
    box(.12,3.1,.12,trim,x+side*2.53,1.55,z+doorSide*2.55);
    box(.36,.5,5.5,stone,x+side*2.77,.38,z);
  }
  box(1.8,.38,.48,trim,x,3.04,z+doorSide*2.52);
  box(1.65,.12,.54,mat(0xcaa979),x,.16,z+doorSide*2.7);
  box(5.8,.19,.46,trim,x,2.9,z-doorSide*2.5);
  box(.25,3.2,.25,trim,x-2.72,1.6,z-doorSide*2.51);
  box(.25,3.2,.25,trim,x+2.72,1.6,z-doorSide*2.51);
  const roofLeft=box(3.6,.42,6.1,roofMat,x-1.45,3.67,z);roofLeft.rotation.z=.25;
  const roofRight=box(3.6,.42,6.1,roofMat,x+1.45,3.67,z);roofRight.rotation.z=-.25;
  const roofDetail=new THREE.Group();scene.add(roofDetail);
  box(.54,.35,6.3,trim,x,4.12,z,roofDetail);
  box(.8,1,.8,stone,x+1.45,4.3,z-1.1,roofDetail);
  box(1.02,.23,1.04,trim,x+1.45,4.85,z-1.1,roofDetail);
  for(const side of [-1,1])for(let i=0;i<6;i++){
    box(3.25,.11,.1,mat(team==='blue'?0xa1b6c2:0xc78775),x+side*1.48,3.08+Math.abs(side)*.09,z-2.5+i,roofDetail).rotation.z=side===-1?.25:-.25;
  }
  houses.push({x,z,roofs:[roofLeft,roofRight],roofDetail});
}
function insideHouse(x,z){return houses.some(h=>Math.abs(x-h.x)<2.15&&Math.abs(z-h.z)<1.9);}
function addCastle(){
  const stone=mat(0xffffff,{map:pixelTexture('stone',4,2)}),light=mat(0xd7e0e0,{map:pixelTexture('stone')}),dark=mat(0x8396a2,{map:pixelTexture('stone',2,2)}),flag=mat(0x287bdc),wood=mat(0xffffff,{map:pixelTexture('wood')});
  box(20,7,3.7,stone,0,3.5,-28);
  box(4.3,7.5,4.8,dark,-7,3.75,-26.7);box(4.3,7.5,4.8,dark,7,3.75,-26.7);
  box(4.7,8.5,4.7,stone,-11,4.25,-27);box(4.7,8.5,4.7,stone,11,4.25,-27);
  box(4.3,3.5,.18,mat(0x354956),0,1.75,-25.95);
  box(3.3,2.8,.23,wood,0,1.4,-25.79);
  box(4.9,.43,.5,light,0,3.55,-25.8);
  for(const sx of [-1,1]){box(.22,2.8,.27,dark,sx*1.65,1.4,-25.6);box(.22,.22,.31,mat(0xd4b46d),sx*.42,1.45,-25.57);}
  for(let x=-9;x<=9;x+=2)box(1.1,1.2,3.9,light,x,7.5,-28);
  for(let row=0;row<5;row++)for(let col=0;col<8;col++){
    const bx=-9.2+col*2.55+(row%2)*.34;
    if(Math.abs(bx)<2.5&&row<2)continue;
    box(1.5,.13,.06,row%3?light:dark,bx,.95+row*1.13,-26.08);
  }
  for(const tx of [-11,11]){
    for(let i=-2;i<=2;i++)box(.85,1.15,4.9,light,tx+i*.95,8.95,-27);
    box(.16,3,.16,dark,tx,10.3,-27);
    box(1.5,.85,.1,flag,tx+.75,11.45,-27);
    box(.7,1.55,.11,mat(0x2c465b),tx,5.4,-24.55);
    box(.98,.24,.48,light,tx,7.95,-24.56);
    for(let y=1.4;y<7;y+=1.5)box(4.78,.18,.42,light,tx,y,-24.5);
  }
  for(const tx of [-6,6]){
    box(.14,3.1,.14,dark,tx,8.7,-25.95);
    box(1.25,2.2,.1,flag,tx,7.9,-25.75);
    box(.12,.12,.13,mat(0xf5cf6b),tx,7.4,-25.67);
  }
}
function addWindmill(){
  const x=-20,z=-12,stone=mat(0xfff0d2,{map:pixelTexture('plaster',2,2)}),wood=mat(0xffffff,{map:pixelTexture('wood')}),cloth=mat(0xf2e9d1);
  box(4.2,5,4.2,stone,x,2.5,z);
  for(const side of [-1,1]){box(.25,5.2,.25,wood,x+side*2,2.6,z+2.12);box(.25,5.2,.25,wood,x+side*2,2.6,z-2.12);}
  box(5,.65,5,wood,x,5.25,z);
  box(4.6,.48,4.6,mat(0xffffff,{map:pixelTexture('roof',2,2)}),x,5.79,z);
  box(1.2,2.1,.12,wood,x,1.1,z+2.17);
  for(const sx of [-1,1]){box(.11,.73,.14,wood,x+sx*.59,2.61,z+2.2);box(.8,.11,.14,wood,x+sx*1.27,3,z+2.2);}
  windmillRotor=new THREE.Group();windmillRotor.position.set(x,5.2,z+2.7);scene.add(windmillRotor);
  box(.55,.55,.5,wood,0,0,0,windmillRotor);
  for(let i=0;i<4;i++){
    const blade=new THREE.Group();blade.rotation.z=i*Math.PI/2;windmillRotor.add(blade);
    box(.16,3.9,.2,wood,0,1.95,0,blade);
    box(1.12,2.55,.08,cloth,.22,2.25,.14,blade);
    for(const side of [-1,1])box(.1,2.6,.12,wood,.22+side*.58,2.25,.22,blade);
    for(let j=0;j<5;j++)box(1.28,.095,.14,wood,.22,1.08+j*.48,.23,blade);
  }
}
function addWatchtower(x,z,team){
  const stone=mat(0xffffff,{map:pixelTexture('stone')}),wood=materials.wood,roof=mat(0xffffff,{map:pixelTexture('roof')}),banner=mat(team==='blue'?blue:red);
  box(4.6,.55,4.6,stone,x,.22,z);
  for(const sx of [-1,1])for(const sz of [-1,1]){
    box(.48,5.7,.48,wood,x+sx*1.7,2.9,z+sz*1.7);
    box(.7,.35,.7,stone,x+sx*1.7,5.75,z+sz*1.7);
  }
  box(5.3,.4,5.3,wood,x,5.42,z);
  for(const sx of [-1,1])for(const sz of [-1,1])box(.9,.7,.85,stone,x+sx*2.15,6,z+sz*2.15);
  box(5.8,.45,5.8,roof,x,6.65,z);
  box(.16,2.4,.16,wood,x,7.95,z);
  box(1.65,.9,.1,banner,x+.9,8.35,z);
  for(let i=0;i<5;i++)box(.12,.12,.14,wood,x-1.72,.9+i*.9,z+2.02);
  obstacles.push({x,z,r:2.45});mapLandmarks.push({x,z,color:team==='blue'?'#2788dc':'#da5961',size:6});
}
function addRuins(x,z){
  const stone=mat(0xffffff,{map:pixelTexture('stone')}),moss=mat(0x779a67,{map:pixelTexture('leaf')});
  const walls=[{x:x-2,z,hx:.35,hz:2.4,h:2.4},{x:x+2,z:z-.85,hx:.35,hz:1.55,h:3.1},{x,z:z-2.25,hx:2.3,hz:.35,h:2.8}];
  for(const wall of walls){
    box(wall.hx*2,wall.h,wall.hz*2,stone,wall.x,wall.h/2,wall.z);
    box(wall.hx*2+.08,.18,wall.hz*2+.08,moss,wall.x,wall.h+.05,wall.z);
    solidRects.push({x:wall.x,z:wall.z,hx:wall.hx,hz:wall.hz});
  }
  for(let i=0;i<9;i++){
    const dx=(i*5%7)-3,dz=(i*11%9)-4;
    if(Math.abs(dx)<1.2&&dz>0)continue;
    box(.72,.24,.65,stone,x+dx,.15,z+dz);
  }
  box(.9,.75,.9,stone,x-.7,.38,z+1.1);obstacles.push({x:x-.7,z:z+1.1,r:.65});
  mapLandmarks.push({x,z,color:'#9eaaa5',size:6});
}
function addMarket(x,z,team){
  const wood=materials.wood,cloth=mat(team==='blue'?0x488dde:0xd96662),white=mat(0xf5e7c9);
  for(const sx of [-1,1])for(const sz of [-1,1])box(.22,3.1,.22,wood,x+sx*2,1.55,z+sz*1.5);
  for(let i=-2;i<=2;i++)box(.9,.16,3.7,i%2?cloth:white,x+i*.9,3.25,z);
  box(3.7,.2,1.2,wood,x,1.15,z);
  for(const sx of [-1,1]){box(.35,1.1,.35,wood,x+sx*1.65,.55,z);box(.85,.8,.85,wood,x+sx*1.23,.45,z+1.75);obstacles.push({x:x+sx*1.23,z:z+1.75,r:.6});}
  box(.8,.45,.8,mat(0xe9c265),x,.85,z-.7);
  mapLandmarks.push({x,z,color:team==='blue'?'#66a8e5':'#e47770',size:5});
}
function addArch(x,z){
  const stone=mat(0xffffff,{map:pixelTexture('stone')}),light=mat(0xd9e3db,{map:pixelTexture('stone')});
  for(const side of [-1,1]){
    box(.9,4.2,1.1,stone,x+side*2.35,2.1,z);
    box(1.25,.38,1.3,light,x+side*2.35,4.3,z);
    solidRects.push({x:x+side*2.35,z,hx:.45,hz:.55});
  }
  box(5.8,.8,1.3,stone,x,4.8,z);
  for(const sx of [-2,0,2])box(.85,.65,1.4,light,x+sx,5.45,z);
  mapLandmarks.push({x,z,color:'#b8c4ba',size:5});
}
function addRockCluster(x,z,scale=1){
  const rock=mat(0xd8d8c8,{map:pixelTexture('stone')});
  const y=terrainHeight(x,z);
  box(1.6*scale,.9*scale,1.45*scale,rock,x,y+.45*scale,z);
  box(.95*scale,.58*scale,1.1*scale,rock,x+.7*scale,y+.29*scale,z-.45*scale);
  box(.7*scale,.45*scale,.9*scale,rock,x-.65*scale,y+.22*scale,z+.36*scale);
  obstacles.push({x,z,r:1.1*scale});
}
function buildMatchFlags(){
  for(const team of ['blue','red']){
    const root=new THREE.Group(),stand=new THREE.Group(),banner=new THREE.Group();
    const color=team==='blue'?blue:red,glow=team==='blue'?0x9de8ff:0xffc2a2;
    box(1.45,.16,1.45,mat(0xe5ca82),0,.04,0,stand);
    const ring=new THREE.Mesh(new THREE.RingGeometry(.91,1.08,28),new THREE.MeshBasicMaterial({color:glow,transparent:true,opacity:.78,side:THREE.DoubleSide}));
    ring.rotation.x=-Math.PI/2;ring.position.y=.15;stand.add(ring);
    box(.15,2.6,.15,materials.dark,0,1.38,0,banner);
    box(1.28,.74,.14,mat(color),.7,2.32,0,banner);
    box(.21,.21,.2,mat(0xffdc6b),0,2.75,0,banner);
    root.add(stand,banner);root.visible=false;scene.add(root);
    flagVisuals[team]={root,stand,banner};
  }
}
function buildWorld() {
  scene=new THREE.Scene();scene.background=new THREE.Color(0x8dc8ff);scene.fog=new THREE.Fog(0xb4d9ee,68,160);
  scene.add(new THREE.HemisphereLight(0xeaf8ff,0x789a64,2.15));
  sun=new THREE.DirectionalLight(0xffe9bc,2.55);sun.position.set(-16,25,16);sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);sun.shadow.camera.left=-52;sun.shadow.camera.right=52;sun.shadow.camera.top=52;sun.shadow.camera.bottom=-52;
  sun.shadow.normalBias=.04;scene.add(sun);
  const tileGeom=new THREE.BoxGeometry(2,.16,2);
  const tileMat=mat(0xffffff,{map:pixelTexture('grass')});
  const tilesPerSide=worldSize/2;
  const ground=new THREE.InstancedMesh(tileGeom,tileMat,tilesPerSide*tilesPerSide);
  const soil=new THREE.InstancedMesh(new THREE.BoxGeometry(2,1,2),mat(0xffffff,{map:pixelTexture('dirt')}),tilesPerSide*tilesPerSide);
  ground.receiveShadow=true;
  const dummy=new THREE.Object3D();const shades=[0xe4ffd4,0xf5ffdc,0xcdf2b8,0xe9ffd3,0xd7f3bc];
  for(let z=0;z<tilesPerSide;z++)for(let x=0;x<tilesPerSide;x++){
    const index=z*tilesPerSide+x;
    const px=-47+x*2,pz=-47+z*2,height=terrainHeight(px,pz);
    dummy.scale.set(1,1,1);dummy.position.set(px,height-.08,pz);dummy.updateMatrix();ground.setMatrixAt(index,dummy.matrix);
    ground.setColorAt(index,new THREE.Color(riverFootprint(px,pz)?0xb5c9a6:shades[(x*7+z*11+x*z)%shades.length]));
    dummy.scale.set(1,height+1.12,1);dummy.position.set(px,(height-1.28)/2,pz);dummy.updateMatrix();soil.setMatrixAt(index,dummy.matrix);
  }
  ground.instanceMatrix.needsUpdate=true;soil.instanceMatrix.needsUpdate=true;soil.receiveShadow=true;scene.add(soil,ground);
  const pathMat=mat(0xffffff,{map:pixelTexture('cobble')});
  const path=new THREE.InstancedMesh(new THREE.BoxGeometry(1.9,.08,1.9),pathMat,48*3+35*2);
  path.receiveShadow=true;let pathIndex=0;
  const placePath=(x,z,i)=>{dummy.scale.set(1,1,1);dummy.position.set(x,.035,z);dummy.updateMatrix();path.setMatrixAt(pathIndex,dummy.matrix);path.setColorAt(pathIndex,new THREE.Color(i%4===0?0xe2e9df:0xf6f3e9));pathIndex++;};
  for(let zi=0;zi<48;zi++)for(let xi=-1;xi<=1;xi++)placePath(xi*2+(zi%7===0?.15:0),-47+zi*2,zi*3+xi);
  for(const z of [-24,24])for(let x=-34;x<=34;x+=2)placePath(x,z,x+z);
  path.count=pathIndex;path.instanceMatrix.needsUpdate=true;scene.add(path);
  const edge=mat(0xffffff,{map:pixelTexture('dirt',8,1)});
  box(97,1.3,.7,edge,0,.55,-48.5);box(97,1.3,.7,edge,0,.55,48.5);
  box(.7,1.3,97,edge,-48.5,.55,0);box(.7,1.3,97,edge,48.5,.55,0);
  const stone=mat(0xffffff,{map:pixelTexture('stone')}),wood=mat(0xffffff,{map:pixelTexture('wood')}),water=mat(0xffffff,{map:pixelTexture('water',1,5),transparent:true,opacity:.78});
  waterMaterial=water;
  box(4.4,.08,71,water,10,.08,0);
  for(const side of [-1,1]){
    box(.42,.45,72,mat(0xd7c59e,{map:pixelTexture('stone',1,12)}),10+side*2.55,.14,0);
    for(let i=0;i<37;i++)box(.85,.18,1.15,stone,10+side*3.03,.2,-35+i*1.9);
  }
  for(const bridgeZ of [-24,0,24]){
    for(let i=0;i<9;i++)box(6.2,.22,.42,wood,10,.38,bridgeZ-2+i*.55);
    for(const side of [-1,1]){
      box(.25,.17,5.1,wood,10+side*2.85,1.18,bridgeZ+.12);
      for(let i=0;i<5;i++)box(.24,1.05,.24,wood,10+side*2.85,.66,bridgeZ-2+i*1.05);
    }
  }
  for(let i=0;i<46;i++)box(.56,.035,.045,mat(0xb9edff),8.2+(i%3)*1.55,.135,-34+i*1.5);
  box(5.6,.24,5.6,stone,0,.12,0);
  box(.6,1.3,.6,wood,0,.65,0);
  box(1.65,.25,1.65,mat(0xd6b778),0,1.45,0);
  obstacles.push({x:0,z:0,r:.9});
  addHouse(-16,16,'blue');addHouse(16,-16,'red');
  addHouse(16,16,'blue');addHouse(-16,-16,'red');
  for(const x of [-30,30]){addHouse(x,31,'blue');addHouse(x,-31,'red');}
  addCastle();addWindmill();
  addWatchtower(-38,5,'blue');addWatchtower(38,-5,'red');
  addWatchtower(26,38,'blue');addWatchtower(-26,-38,'red');
  addRuins(-29,-4);addRuins(29,4);addRuins(-11,-39);addRuins(17,39);
  addMarket(-10,27,'blue');addMarket(20,-26,'red');
  addMarket(-29,14,'blue');addMarket(29,-14,'red');
  addArch(0,16);addArch(0,-12);
  for(const [x,z,size] of [[-18,4,1.1],[22,8,1.2],[-24,-22,1.4],[23,21,1.1],[-7,34,.9],[36,20,1.1],[-36,-18,1.2]])addRockCluster(x,z,size);
  const terrainDirt=mat(0xffffff,{map:pixelTexture('dirt',3,1)}),terrainGrass=mat(0xffffff,{map:pixelTexture('grass',3,1)});
  for(const side of [-1,1])for(let i=0;i<24;i++){
    const z=-46+i*4,height=.6+(i*7%4)*.42;
    box(3.4,height,3.9,terrainDirt,side*50.6,height/2-.2,z);
    box(3.5,.18,3.95,terrainGrass,side*50.6,height-.13,z);
  }
  for(let i=0;i<105;i++){
    const angle=i*2.39996, r=9+(i*19%37);
    const x=Math.cos(angle)*r,z=Math.sin(angle)*r;
    if(Math.abs(x)>44||Math.abs(z)>44||Math.abs(x)<5||Math.abs(x-10)<4&&Math.abs(z)<36||Math.abs(Math.abs(z)-24)<3&&Math.abs(x)<36||
      houses.some(h=>Math.hypot(x-h.x,z-h.z)<6.5)||Object.values(flagBases).some(p=>Math.hypot(x-p.x,z-p.z)<5)||Object.values(spawnPads).flat().some(p=>Math.hypot(x-p.x,z-p.z)<5)||
      obstacles.some(o=>Math.hypot(x-o.x,z-o.z)<4.5)||solidRects.some(w=>Math.abs(x-w.x)<w.hx+2&&Math.abs(z-w.z)<w.hz+2))continue;
    addTree(Math.round(x),Math.round(z));
  }
  buildMatchFlags();
  const grassStems=new THREE.InstancedMesh(new THREE.BoxGeometry(.17,.46,.17),mat(0x70b849),520);
  const flowers=new THREE.InstancedMesh(new THREE.BoxGeometry(.25,.25,.25),mat(0xffffff),155);
  let stemCount=0,flowerCount=0;
  const flowerColors=[0xffe078,0xffffff,0xffb1a0,0x9cd5ff];
  for(let i=0;i<750;i++){
    const x=((i*119)%941)/10-47,z=((i*181+37)%941)/10-47;
    if(Math.abs(x)<4.4||Math.abs(x-10)<4&&Math.abs(z)<36||houses.some(h=>Math.hypot(x-h.x,z-h.z)<4.7)||Math.hypot(x,z)<3.5)continue;
    dummy.scale.set(1,1,1);
    if(stemCount<520){dummy.position.set(x,terrainHeight(x,z)+.27,z);dummy.rotation.y=i*.7;dummy.updateMatrix();grassStems.setMatrixAt(stemCount,dummy.matrix);grassStems.setColorAt(stemCount,new THREE.Color(i%3===0?0xb6ec78:0xd4f6a4));stemCount++;}
    if(i%3===0&&flowerCount<155){dummy.position.set(x,terrainHeight(x,z)+.55,z);dummy.updateMatrix();flowers.setMatrixAt(flowerCount,dummy.matrix);flowers.setColorAt(flowerCount,new THREE.Color(flowerColors[i%4]));flowerCount++;}
  }
  grassStems.count=stemCount;flowers.count=flowerCount;grassStems.instanceMatrix.needsUpdate=true;flowers.instanceMatrix.needsUpdate=true;scene.add(grassStems,flowers);
  const cloud=mat(0xffffff);
  for(const [x,y,z] of [[-18,17,-58],[16,18,-53],[1,16,-64],[-39,18,-32],[36,17,15]]){
    box(4,.8,1.8,cloud,x,y,z);box(2.3,1.3,2,cloud,x-.9,y+.55,z);box(2.5,1.1,1.9,cloud,x+1,y+.45,z);
  }
  buildNavigation();
  batchStaticBoxes();
  camera=new THREE.PerspectiveCamera(68,innerWidth/innerHeight,.1,180);
  camera.position.set(0,8,45);camera.lookAt(0,1,32);scene.add(camera);
  renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.setSize(innerWidth,innerHeight);
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  sceneHost.appendChild(renderer.domElement);
  renderer.domElement.addEventListener('pointerdown',event=>{
    if(!session||lookPointerId!==null)return;
    lookPointerId=event.pointerId;lookX=event.clientX;lookY=event.clientY;
    renderer.domElement.setPointerCapture(event.pointerId);
  });
  renderer.domElement.addEventListener('pointermove',event=>{
    if(event.pointerId!==lookPointerId||!session)return;
    viewYaw=Math.atan2(Math.sin(viewYaw-(event.clientX-lookX)*.004),Math.cos(viewYaw-(event.clientX-lookX)*.004));
    viewPitch=THREE.MathUtils.clamp(viewPitch-(event.clientY-lookY)*.0035,-1.1,1.1);
    lookX=event.clientX;lookY=event.clientY;
    session.rot=viewYaw;
  });
  const stopLooking=event=>{if(event.pointerId===lookPointerId)lookPointerId=null;};
  renderer.domElement.addEventListener('pointerup',stopLooking);
  renderer.domElement.addEventListener('pointercancel',stopLooking);
  renderer.domElement.addEventListener('lostpointercapture',stopLooking);
  addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
}
function snapCamera(){
  if(!session||!camera)return;
  viewYaw=session.rot;viewPitch=0;
  cameraGroundY=groundSurfaceHeight(session.x,session.z);landingDip=0;wasAirborne=false;
  camera.position.set(session.x,cameraGroundY+2.34,session.z);
  aimCamera(camera.position.y);
}
function aimCamera(eyeY){
  const horizontal=Math.cos(viewPitch);
  camera.lookAt(camera.position.x+Math.sin(viewYaw)*horizontal*10,eyeY+Math.sin(viewPitch)*10,camera.position.z+Math.cos(viewYaw)*horizontal*10);
}
function faceVisibleToViewer(player,x,z){
  const distance=Math.hypot(x-player.x,z-player.z);
  return distance>.01&&(Math.sin(player.rot||0)*(x-player.x)+Math.cos(player.rot||0)*(z-player.z))/distance>.3;
}
function hasSightLine(x1,z1,x2,z2){
  const steps=Math.ceil(Math.hypot(x2-x1,z2-z1)/.55);
  const startY=groundSurfaceHeight(x1,z1)+2.25,endY=groundSurfaceHeight(x2,z2)+2.3;
  for(let i=2;i<steps-1;i++){
    const t=i/steps,x=x1+(x2-x1)*t,z=z1+(z2-z1)*t;
    if(solidRects.some(r=>Math.abs(x-r.x)<r.hx&&Math.abs(z-r.z)<r.hz)||obstacles.some(o=>Math.hypot(x-o.x,z-o.z)<o.r*.68))return false;
    if(terrainHeight(x,z)>startY+(endY-startY)*t-.12)return false;
  }
  return true;
}
function canMove(x,z){return Math.abs(x)<worldSize/2-1.5&&Math.abs(z)<worldSize/2-1.5&&!obstacles.some(o=>Math.hypot(x-o.x,z-o.z)<o.r+.42)&&!solidRects.some(r=>Math.abs(x-r.x)<r.hx+.38&&Math.abs(z-r.z)<r.hz+.38);}
function buildNavigation(){
  const step=1.5,size=63,min=-46.5,passable=new Uint8Array(size*size);
  for(let z=0;z<size;z++)for(let x=0;x<size;x++)passable[x+z*size]=canMove(min+x*step,min+z*step)?1:0;
  navigation={step,size,min,passable};
}
function routeClear(x1,z1,x2,z2){
  const steps=Math.ceil(Math.hypot(x2-x1,z2-z1)/1.25);
  for(let i=1;i<steps;i++){const t=i/steps;if(!canMove(x1+(x2-x1)*t,z1+(z2-z1)*t))return false;}
  return true;
}
function findRoute(x1,z1,x2,z2){
  const {step,size,min,passable}=navigation;
  const nearest=(x,z)=>{
    const gx=Math.round((x-min)/step),gz=Math.round((z-min)/step);
    let best=-1,distance=Infinity;
    for(let dz=-3;dz<=3;dz++)for(let dx=-3;dx<=3;dx++){
      const cx=gx+dx,cz=gz+dz,index=cx+cz*size;
      if(cx<0||cx>=size||cz<0||cz>=size||!passable[index])continue;
      const d=(min+cx*step-x)**2+(min+cz*step-z)**2;
      if(d<distance){distance=d;best=index;}
    }
    return best;
  };
  const start=nearest(x1,z1),goal=nearest(x2,z2);
  if(start<0||goal<0||start===goal)return [];
  const previous=new Int32Array(size*size);previous.fill(-1);previous[start]=start;
  const queue=new Int32Array(size*size);queue[0]=start;let head=0,tail=1;
  while(head<tail&&previous[goal]<0){
    const current=queue[head++],cx=current%size,cz=Math.floor(current/size);
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const nx=cx+dx,nz=cz+dz,index=nx+nz*size;
      if(nx<0||nx>=size||nz<0||nz>=size||!passable[index]||previous[index]>=0)continue;
      const mx=min+(cx+nx)*step/2,mz=min+(cz+nz)*step/2;
      if(!canMove(mx,mz))continue;
      previous[index]=current;queue[tail++]=index;
    }
  }
  if(previous[goal]<0)return [];
  const path=[];
  for(let index=goal;index!==start;index=previous[index])path.push({x:min+(index%size)*step,z:min+Math.floor(index/size)*step});
  return path.reverse();
}
function setTyped(value){typed=value.slice(0,3);answerText.textContent=typed||'NHẬP SỐ';answerText.parentElement.classList.toggle('empty',!typed);}
function showFeedback(text){feedbackEl.textContent=text;feedbackEl.classList.remove('show');void feedbackEl.offsetWidth;feedbackEl.classList.add('show');}
function spawnSplash(x,z){
  for(let i=0;i<5;i++){
    const angle=i*Math.PI*2/5+Math.random()*.45;
    const particle=new THREE.Mesh(splashGeometry,new THREE.MeshBasicMaterial({color:i%2?0xaff3ff:0xffffff,transparent:true,opacity:.9}));
    particle.position.set(x+Math.sin(angle)*.24,.15,z+Math.cos(angle)*.24);
    particle.userData={vx:Math.sin(angle)*(1+Math.random()*.6),vz:Math.cos(angle)*(1+Math.random()*.6),vy:1.5+Math.random()*.5,age:0};
    scene.add(particle);splashParticles.push(particle);
  }
}
function animateSplashes(dt){
  for(let i=splashParticles.length-1;i>=0;i--){
    const particle=splashParticles[i],data=particle.userData;data.age+=dt;
    if(data.age>.55){scene.remove(particle);particle.material.dispose();splashParticles.splice(i,1);continue;}
    particle.position.x+=data.vx*dt;particle.position.z+=data.vz*dt;
    particle.position.y+=(data.vy-data.age*5)*dt;
    particle.material.opacity=.9*(1-data.age/.55);
  }
}
function setWrongAttempts(count){
  wrongAttempts=Math.max(0,Math.min(3,count));
  $('strikeMeter').textContent=`LẦN SAI: ${wrongAttempts}/3`;
  $('strikeBadge').textContent=wrongAttempts?`${wrongAttempts}/3`:'';
  $('strikeMeter').classList.toggle('danger',wrongAttempts>=2);
}
function wrongGuessFeedback(selfEliminated=false){
  const app=$('app');app.classList.remove('wrong-guess');void app.offsetWidth;app.classList.add('wrong-guess');
  setTimeout(()=>app.classList.remove('wrong-guess'),selfEliminated?650:390);
  if(navigator.vibrate)navigator.vibrate(selfEliminated?[80,60,130]:[45]);
  try{
    const audio=new (window.AudioContext||window.webkitAudioContext)();
    const osc=audio.createOscillator(),gain=audio.createGain();
    osc.type='square';osc.frequency.setValueAtTime(selfEliminated?230:340,audio.currentTime);
    osc.frequency.exponentialRampToValueAtTime(100,audio.currentTime+.17);
    gain.gain.setValueAtTime(.045,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.2);
    osc.connect(gain);gain.connect(audio.destination);osc.start();osc.stop(audio.currentTime+.21);
    osc.onended=()=>audio.close();
  }catch{}
}
async function api(path,payload,timeoutMs=0){
  const controller=timeoutMs?new AbortController():null;
  const timeout=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
  // Skip the extra Vercel Function hop for the public game URL.
  const direct=location.hostname==='catch-number-game.vercel.app';
  const endpoint=direct?`https://catch-number-arena-vuchinsu.trantran972.chatgpt.site/api/${path}`:`/api/${path}`;
  const options={method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal:controller?.signal};
  try{
    const response=await fetch(endpoint,options);
    const data=await response.json();
    if(!response.ok)throw Object.assign(new Error(data.error||'Kết nối thất bại.'),data);
    return data;
  }catch(err){
    if(err.name==='AbortError')throw new Error('Kết nối quá lâu. Vui lòng thử lại.');
    throw err;
  }finally{if(timeout!==null)clearTimeout(timeout);}
}
function updateFlagState(flags,started){
  flagStates=flags;
  const panel=$('ctfObjective');
  panel.hidden=!session||!myAlive||session.rule!=='ctf'||!started||!flags;
  if(panel.hidden)return;
  const own=session.team,enemy=own==='blue'?'red':'blue';
  const ownFlag=flags[own],enemyFlag=flags[enemy];
  if(previousFlagStates){
    if(enemyFlag.carrierId===session.id&&previousFlagStates[enemy].carrierId!==session.id)showFeedback('ĐÃ CƯỚP CỜ! MANG VỀ CĂN CỨ');
    else if(ownFlag.home&&!previousFlagStates[own].home)showFeedback('CỜ NHÀ ĐÃ TRỞ VỀ!');
  }
  previousFlagStates=structuredClone(flags);
  panel.classList.toggle('carrying',enemyFlag.carrierId===session.id);
  panel.classList.toggle('defend',!ownFlag.home&&enemyFlag.carrierId!==session.id);
  if(enemyFlag.carrierId===session.id){$('ctfTitle').textContent='⚑ BẠN ĐANG MANG CỜ';$('ctfDetail').textContent=ownFlag.home?'Chạy về cờ nhà để ghi điểm':'Cờ nhà chưa về · bảo vệ lá cờ';}
  else if(!ownFlag.home){$('ctfTitle').textContent='⚠ CỜ NHÀ BỊ CƯỚP';$('ctfDetail').textContent=ownFlag.carrierId?'Nhập số hạ người mang cờ':'Chạm cờ rơi để trả về';}
  else if(enemyFlag.carrierId){$('ctfTitle').textContent='⚑ ĐỒNG ĐỘI MANG CỜ';$('ctfDetail').textContent='Bảo vệ người mang cờ';}
  else{$('ctfTitle').textContent=`⚑ CƯỚP CỜ ${enemy==='red'?'ĐỎ':'XANH'}`;$('ctfDetail').textContent='Mang về nhà · nhập số hạ địch';}
}
function updateFlagVisuals(time){
  for(const team of ['blue','red']){
    const visual=flagVisuals[team],flag=flagStates?.[team];
    if(!visual)continue;
    visual.root.visible=Boolean(session?.rule==='ctf'&&flag);
    if(!visual.root.visible)continue;
    const carrier=flag.carrierId&&players.get(flag.carrierId);
    if(flag.carrierId===session.id){visual.root.visible=false;continue;}
    if(flag.carrierId&&!carrier){visual.root.visible=false;continue;}
    const x=carrier?.x??flag.x,z=carrier?.z??flag.z;
    visual.root.position.set(x,groundSurfaceHeight(x,z)+(carrier?1.7:0)+Math.sin(time*.003+team.length)*.045,z);
    visual.stand.visible=!carrier;
    visual.root.scale.setScalar(carrier?.72:1);
    visual.banner.rotation.y=Math.sin(time*.002+team.length)*.11;
  }
}
function updateLobby(state){
  if(session?.mode!=='online')return;
  if(state.room.startedAt){
    if(session.inLobby){session.inLobby=false;$('lobby').hidden=true;lastLobbyState=null;showFeedback('TRẬN ĐẤU BẮT ĐẦU!');}
    return;
  }
  session.inLobby=true;lastLobbyState=state;
  const rows=state.players,me=rows.find(player=>player.id===session.id);
  if(me)session.ready=Boolean(me.ready);
  session.hostId=state.room.hostId;
  const isHost=session.hostId===session.id,allReady=rows.length>=2&&rows.every(player=>player.ready);
  $('lobby').hidden=false;$('lobbyCode').textContent=session.code;
  $('lobbyMode').textContent=`${session.rule==='ctf'?'CƯỚP CỜ':'ĐẤU SỐ'} · 2–12 NGƯỜI`;
  $('lobbyCount').textContent=`${rows.length} / 12 NGƯỜI CHƠI`;
  for(const team of ['blue','red']){
    const list=$(`lobby${team==='blue'?'Blue':'Red'}`);
    const members=rows.filter(player=>player.team===team);
    if(!members.length){const empty=document.createElement('span');empty.className='lobby-empty';empty.textContent='Đang chờ người chơi';list.replaceChildren(empty);continue;}
    list.replaceChildren(...members.map(player=>{
      const row=document.createElement('div'),name=document.createElement('b'),state=document.createElement('small');
      row.className=`lobby-person${player.ready?' ready':''}`;
      name.textContent=`${player.name}${player.id===session.hostId?' ★':''}`;
      state.textContent=player.ready?'SẴN SÀNG':'CHƯA SẴN SÀNG';
      row.append(name,state);return row;
    }));
  }
  $('lobbyReady').textContent=session.ready?'HỦY SẴN SÀNG':'SẴN SÀNG';
  $('lobbyReady').classList.toggle('is-ready',session.ready);
  $('lobbyReady').disabled=lobbyActionPending;
  $('lobbyStart').hidden=!isHost;$('lobbyStart').disabled=lobbyActionPending||!allReady;
  $('lobbyHint').textContent=rows.length<2?'Mời ít nhất 1 người bạn bằng mã phòng.':!allReady?'Chờ mọi người bấm Sẵn sàng.':isHost?'Tất cả đã sẵn sàng. Bạn có thể bắt đầu trận.':'Tất cả đã sẵn sàng. Chờ chủ phòng bắt đầu.';
}
function updateHud(state,requestStartedAt=performance.now()){
  session.rule=state.room.mode||session.rule;
  $('roomCode').textContent=session.code;
  $('roomModeLabel').textContent=session.mode==='bot'?'CHẾ ĐỘ':'PHÒNG';
  $('blueScoreLabel').textContent=session.rule==='ctf'?'CỜ XANH':'PHE XANH';
  $('redScoreLabel').textContent=session.rule==='ctf'?'CỜ ĐỎ':'PHE ĐỎ';
  $('blueScore').textContent=state.room.blue;$('redScore').textContent=state.room.red;
  if(!state.room.startedAt){matchEndAt=0;matchStartedAt=null;}
  else if(!matchEndAt||(session.mode==='online'&&matchStartedAt!==state.room.startedAt)){
    const transit=session.mode==='online'?Math.min(2000,Math.max(0,(performance.now()-requestStartedAt)/2)):0;
    matchEndAt=performance.now()+Math.max(0,state.room.remaining-transit);
    matchStartedAt=state.room.startedAt;
  }
  const active=state.players.length;
  $('playerCount').textContent=active;
  $('playerTypeLabel').textContent=session.mode==='bot'?'NHÂN VẬT':'NGƯỜI CHƠI';
  $('matchStatus').textContent=!state.room.startedAt?'PHÒNG CHỜ':session.rule==='ctf'?'CƯỚP CỜ · 3 ĐIỂM':session.mode==='bot'?'CHƠI VỚI MÁY':active<2?'ĐỐI THỦ RỜI PHÒNG':'ĐANG THI ĐẤU';
  if(!state.room.startedAt){$('centerHint').classList.add('hidden');}
  else if(session.rule==='ctf'){$('centerHint').classList.add('hidden');hintDismissed=true;}
  else if(!hintDismissed){$('centerHint').textContent=session.mode==='bot'?'RỜI ĐIỂM XUẤT PHÁT · TÌM PHE ĐỎ':'RỜI ĐIỂM XUẤT PHÁT · TÌM ĐỐI THỦ';$('centerHint').classList.remove('hidden');}
  updateFlagState(state.room.flags,state.room.startedAt);
  updateLobby(state);
  const goal=session.rule==='ctf'?capturesToWin:scoreToWin;
  if(state.room.startedAt&&(state.room.blue>=goal||state.room.red>=goal||state.room.remaining<=0))finishMatch(state.room);
}
function showDeath(killerId,killerName,deadAt){
  const entering=deathSequenceStartedAt===-Infinity;
  killerViewId=killerId||null;
  $('killcamLabel').textContent=killerViewId?(session?.mode==='online'?'NGƯỜI CHƠI ĐÃ HẠ BẠN':'MÁY ĐÃ HẠ BẠN'):'BẠN ĐÃ BỊ HẠ';
  $('killerName').textContent=killerName||(killerViewId?'Đối thủ':'Tự nhập sai 3 lần');
  if(entering)deathStartedAt=deadAt?(deadAt>1e12?performance.now()-Math.max(0,Date.now()+serverClockOffset-deadAt):deadAt):performance.now();
  if(entering){
    deathSequenceStartedAt=performance.now();deathFacing=session?.rot??viewYaw;
    $('respawn').hidden=true;$('deathImpact').hidden=false;
    $('ctfObjective').hidden=true;setTypeOpen(false);setToolsOpen(false);$('photoPanel').hidden=true;$('pausePanel').hidden=true;paused=false;
  }
}
function clearDeath(){killerViewId=null;deathStartedAt=deathSequenceStartedAt=-Infinity;$('respawn').hidden=true;$('deathImpact').hidden=true;if(localAvatar)localAvatar.body.position.y=0;}
function syncPlayers(rows,sentPosition=null){
  const seen=new Set();
  const receivedAt=performance.now();
  for(const row of rows){
    seen.add(row.id);const previous=players.get(row.id);players.set(row.id,row);
    if(row.id===session.id){
      if(!localAvatar)continue;
      if(myAlive!==Boolean(row.alive)){
        myAlive=Boolean(row.alive);
        if(myAlive){clearDeath();session.x=row.x;session.z=row.z;snapCamera();setWrongAttempts(0);showFeedback('ĐÃ HỒI SINH!');}
      }
      if(!row.alive)showDeath(row.killer_id,row.killer_name,row.dead_at);
      if(session.mode==='online')setWrongAttempts(row.wrong_attempts||0);
      const serverCorrected=sentPosition&&Math.hypot(row.x-sentPosition.x,row.z-sentPosition.z)>.25;
      if((serverCorrected||!sentPosition)&&Math.hypot(session.x-row.x,session.z-row.z)>2.5){session.x=row.x;session.z=row.z;snapCamera();}
      session.number=row.number;
      if(session.mode==='online'&&session.hide!==Boolean(row.hidden))applyHideState(Boolean(row.hidden));
      localAvatar.root.visible=Boolean(row.alive);
      changeNumber(localAvatar,row.number);
      continue;
    }
    let avatar=remoteAvatars.get(row.id);
    if(!avatar){avatar=createAvatar(row.team,row.name,row.number);avatar.root.position.set(row.x,groundSurfaceHeight(row.x,row.z),row.z);remoteAvatars.set(row.id,avatar);}
    const teleported=(previous&&!previous.alive&&row.alive)||(avatar.destX!==undefined&&Math.hypot(row.x-avatar.destX,row.z-avatar.destZ)>16);
    if(teleported)avatar.root.position.set(row.x,groundSurfaceHeight(row.x,row.z),row.z);
    if(avatar.lastSnapshotAt!==undefined&&!teleported){
      const seconds=(receivedAt-avatar.lastSnapshotAt)/1000;
      const dx=row.x-avatar.destX,dz=row.z-avatar.destZ,distance=Math.hypot(dx,dz);
      if(seconds>.07&&seconds<3&&distance>.025){
        const speed=Math.min(9.5,distance/seconds);
        avatar.velocityX=dx/distance*speed;avatar.velocityZ=dz/distance*speed;
      }else{avatar.velocityX=0;avatar.velocityZ=0;}
    }else{avatar.velocityX=0;avatar.velocityZ=0;}
    avatar.lastSnapshotAt=receivedAt;
    avatar.destX=row.x;avatar.destZ=row.z;avatar.destRot=row.rot;
    avatar.root.visible=Boolean(row.alive)&&((!myAlive&&row.id===killerViewId)||(!(row.hidden&&row.team!==session.team)&&Math.hypot(row.x-session.x,row.z-session.z)<=(binocularActive?45:inventory.camera?30:18)));changeNumber(avatar,row.number);
  }
  for(const [id,avatar] of remoteAvatars)if(!seen.has(id)){scene.remove(avatar.root);remoteAvatars.delete(id);players.delete(id);}
}
async function syncLoop(){
  if(!session||session.mode==='bot'||matchEnded)return;
  if(syncing)return;
  syncing=true;
  const activeSession=session;
  const sentPosition={x:session.x,z:session.z};
  const requestStartedAt=performance.now();
  try{
    const state=await api('sync',{code:session.code,id:session.id,token:session.token,x:sentPosition.x,z:sentPosition.z,rot:session.rot,hide:session.hide});
    if(session!==activeSession)return;
    updateHud(state,requestStartedAt);if(session){syncPlayers(state.players,sentPosition);updatePickups(state.pickups||[],state.serverTime);}
  }catch(err){if(session===activeSession)showFeedback(err.message||'MẤT KẾT NỐI');}
  finally{syncing=false;if(session&&session.mode!=='bot'&&!matchEnded)setTimeout(syncLoop,40);}
}
function botNumber(){
  const used=new Set([...players.values()].filter(player=>player.alive).map(player=>player.number));
  let number=100+Math.floor(Math.random()*900);
  while(used.has(number))number=100+(number-99)%900;
  return number;
}
function homeFlags(){return {blue:{...flagBases.blue,carrierId:null,home:true,droppedAt:0},red:{...flagBases.red,carrierId:null,home:true,droppedAt:0}};}
function dropBotFlag(player,time){
  if(botMatch?.rule!=='ctf')return;
  for(const team of ['blue','red'])if(botMatch.flags[team].carrierId===player.id)botMatch.flags[team]={x:player.x,z:player.z,carrierId:null,home:false,droppedAt:time};
}
function touchBotFlag(player,time){
  if(botMatch?.rule!=='ctf'||!player.alive)return;
  const own=player.team,enemy=own==='blue'?'red':'blue',flags=botMatch.flags;
  const ownFlag=flags[own],enemyFlag=flags[enemy];
  if(enemyFlag.carrierId===player.id&&Math.hypot(player.x-flagBases[own].x,player.z-flagBases[own].z)<3.3&&ownFlag.home){
    botMatch[own]++;flags[enemy]={...flagBases[enemy],carrierId:null,home:true,droppedAt:0};
    if(player.id===session.id||own==='red')showFeedback(own==='blue'?'GHI ĐIỂM CƯỚP CỜ! +1':'PHE ĐỎ ĐÃ GHI ĐIỂM!');
  }else if(!ownFlag.home&&!ownFlag.carrierId&&Math.hypot(player.x-ownFlag.x,player.z-ownFlag.z)<2.5){
    flags[own]={...flagBases[own],carrierId:null,home:true,droppedAt:0};
    if(player.id===session.id)showFeedback('ĐÃ TRẢ CỜ NHÀ!');
  }else if(!enemyFlag.carrierId&&Math.hypot(player.x-enemyFlag.x,player.z-enemyFlag.z)<2.5){
    enemyFlag.carrierId=player.id;enemyFlag.home=false;enemyFlag.droppedAt=0;
    if(player.id===session.id)showFeedback('ĐÃ CƯỚP CỜ · CHẠY VỀ CĂN CỨ!');
  }
}
function updateBotHud(time){
  if(!botMatch||!session)return;
  botMatch.lastHud=time;
  const remaining=Math.max(0,matchDuration-(time-botMatch.startedAt));
  updateHud({room:{mode:botMatch.rule,blue:botMatch.blue,red:botMatch.red,flags:botMatch.rule==='ctf'?botMatch.flags:null,startedAt:botMatch.startedAt,remaining},players:[...players.values()]});
}
function startBotGame(){
  const name=$('nameInput').value.trim()||'Người chơi';
  players.clear();for(const avatar of remoteAvatars.values())scene.remove(avatar.root);remoteAvatars.clear();
  if(localAvatar)scene.remove(localAvatar.root);
  session={mode:'bot',rule:selectedRule,code:'BOT',id:'you',team:'blue',...spawnPads.blue[0],rot:Math.PI,number:botNumber(),hide:false};
  resetTools();
  updatePickups(pickupSpawns.map(item=>({...item,availableAt:0})));
  localAvatar=createAvatar('blue',name,session.number,true);
  localAvatar.root.position.set(session.x,groundSurfaceHeight(session.x,session.z),session.z);
  snapCamera();
  const player={id:session.id,name,team:'blue',x:session.x,z:session.z,rot:session.rot,number:session.number,alive:1,hidden:0,dead_at:0};
  players.set(player.id,player);
  const initial=[
    {team:'blue',...spawnPads.blue[1]},{team:'blue',...spawnPads.blue[2]},
    {team:'red',...spawnPads.red[0]},{team:'red',...spawnPads.red[1]},{team:'red',...spawnPads.red[2]},
  ];
  const bots=initial.map((spot,index)=>{
    const row={id:`bot-${index}`,name:`Máy ${spot.team==='blue'?'Xanh':'Đỏ'} ${spot.team==='blue'?index+1:index-1}`,team:spot.team,x:spot.x,z:spot.z,rot:spot.team==='blue'?Math.PI:0,number:botNumber(),alive:1,hidden:0,dead_at:0,cooldown:2+Math.random()*3,spawnX:spot.x,spawnZ:spot.z};
    players.set(row.id,row);return row;
  });
  botMatch={rule:session.rule,blue:0,red:0,flags:homeFlags(),startedAt:performance.now(),scoutUntil:performance.now()+4000,lastHud:0,bots};
  previousFlagStates=null;
  $('myTeam').textContent='BẠN: PHE XANH';$('myTeam').className='my-team blue';
  overlay.classList.add('hidden');matchEnded=false;myAlive=true;hintDismissed=false;$('respawn').hidden=true;setWrongAttempts(0);
  setTyped('');syncPlayers([...players.values()]);updateBotHud(performance.now());
}
function advanceBots(dt,time){
  if(!botMatch||!session||matchEnded)return;
  const player=players.get(session.id);
  player.x=session.x;player.z=session.z;player.rot=session.rot;player.hidden=session.hide?1:0;
  if(botMatch.rule==='ctf'){
    for(const team of ['blue','red']){
      const flag=botMatch.flags[team];
      if(!flag.home&&!flag.carrierId&&time-flag.droppedAt>15000)botMatch.flags[team]={...flagBases[team],carrierId:null,home:true,droppedAt:0};
    }
    touchBotFlag(player,time);
  }
  if(!player.alive&&time-player.dead_at>=respawnDuration){
    player.alive=1;player.dead_at=0;player.killer_id=null;player.killer_name=null;player.number=botNumber();player.wrong_attempts=0;setWrongAttempts(0);
    session.x=spawnPads.blue[0].x;session.z=spawnPads.blue[0].z;snapCamera();myAlive=true;clearDeath();
    localAvatar.root.visible=true;changeNumber(localAvatar,player.number);showFeedback('ĐÃ HỒI SINH!');
  }
  for(const bot of botMatch.bots){
    if(!bot.alive){
      if(time-bot.dead_at>=respawnDuration){
        bot.alive=1;bot.dead_at=0;bot.number=botNumber();bot.cooldown=2.5;bot.path=null;bot.repathAt=0;
        bot.x=bot.spawnX;bot.z=bot.spawnZ;
        const avatar=remoteAvatars.get(bot.id);if(avatar){avatar.root.visible=true;changeNumber(avatar,bot.number);}
      }
      continue;
    }
    bot.cooldown-=dt;
    if(time<botMatch.scoutUntil)continue;
    const targets=[...players.values()].filter(other=>other.team!==bot.team&&other.alive&&!other.hidden);
    targets.sort((a,b)=>Math.hypot(a.x-bot.x,a.z-bot.z)-Math.hypot(b.x-bot.x,b.z-bot.z));
    const target=targets[0];
    let goal=target;
    if(botMatch.rule==='ctf'){
      const enemy=bot.team==='blue'?'red':'blue',enemyFlag=botMatch.flags[enemy],ownFlag=botMatch.flags[bot.team];
      if(enemyFlag.carrierId===bot.id)goal=flagBases[bot.team];
      else if(!enemyFlag.carrierId)goal=enemyFlag;
      else if(ownFlag.carrierId)goal=players.get(ownFlag.carrierId)||target;
      else goal=target||flagBases[enemy];
    }
    const distance=goal?Math.hypot(goal.x-bot.x,goal.z-bot.z):0;
    if(goal&&distance>2.5){
      if(!bot.path||time>=bot.repathAt){bot.path=routeClear(bot.x,bot.z,goal.x,goal.z)?[]:findRoute(bot.x,bot.z,goal.x,goal.z);bot.repathAt=time+2400;}
      while(bot.path.length&&Math.hypot(bot.path[0].x-bot.x,bot.path[0].z-bot.z)<.9)bot.path.shift();
      const waypoint=bot.path[0]||goal,wayDistance=Math.max(.001,Math.hypot(waypoint.x-bot.x,waypoint.z-bot.z));
      const dx=(waypoint.x-bot.x)/wayDistance,dz=(waypoint.z-bot.z)/wayDistance,step=(bot.team==='red'?3.15:2.9)*dt*(inRiver(bot.x,bot.z)?.54:1);
      const direction=Math.atan2(dx,dz),side=Number(bot.id.slice(4))%2?-1:1;
      for(const offset of [0,side*.55,-side*.55,side*1.1,-side*1.1,side*1.65,-side*1.65,Math.PI]){
        const angle=direction+offset,nx=bot.x+Math.sin(angle)*step,nz=bot.z+Math.cos(angle)*step;
        if(canMove(nx,nz)){bot.x=nx;bot.z=nz;bot.rot=angle;break;}
      }
    }
    if(target&&Math.hypot(target.x-bot.x,target.z-bot.z)<=2.5&&bot.cooldown<=0){
      target.alive=0;target.dead_at=time;target.killer_id=bot.id;target.killer_name=bot.name;
      if(botMatch.rule==='ctf')dropBotFlag(target,time);else botMatch[bot.team]++;
      bot.cooldown=12+Math.random()*4;
      if(target.id===session.id){myAlive=false;showDeath(bot.id,bot.name,time);localAvatar.root.visible=false;}
      else{const avatar=remoteAvatars.get(target.id);if(avatar)avatar.root.visible=false;}
    }
    if(botMatch.rule==='ctf')touchBotFlag(bot,time);
    const avatar=remoteAvatars.get(bot.id);
    if(avatar){avatar.destX=bot.x;avatar.destZ=bot.z;avatar.destRot=bot.rot;}
  }
  if(time-botMatch.lastHud>200)updateBotHud(time);
}
async function enterRoom(action){
  if(roomRequestPending)return;
  const name=$('nameInput').value.trim()||'Người chơi';
  const code=$('joinInput').value.trim().toUpperCase();
  $('formError').textContent='';
  if(action==='join'&&code.length!==6){$('formError').textContent='Nhập mã phòng gồm 6 ký tự.';return;}
  roomRequestPending=true;
  const status=$('roomStatus'),button=$(action==='create'?'createButton':'joinButton');
  const anchor=action==='create'?button:button.parentElement;
  anchor.parentElement.insertBefore(status,anchor.nextSibling);
  status.hidden=false;status.classList.remove('error');status.setAttribute('role','status');
  status.textContent=action==='create'?'Đang tạo phòng và kết nối máy chủ...':'Đang kiểm tra mã phòng và kết nối...';
  button.classList.add('loading');
  $('createButton').textContent=action==='create'?'ĐANG TẠO PHÒNG…':$('createButton').textContent;
  $('joinButton').textContent=action==='join'?'ĐANG VÀO…':'VÀO PHÒNG';
  $('menuForm').setAttribute('aria-busy','true');
  for(const id of ['createButton','joinButton','botButton','numbersMode','ctfMode','nameInput','joinInput'])$(id).disabled=true;
  let failed=false;
  try{
    const data=await api(action,{name,code,mode:selectedRule},15000);
    session={...data,mode:'online',rule:data.mode||'numbers',rot:data.team==='blue'?Math.PI:0,hide:false,inLobby:true};
    selectRule(session.rule);
    resetTools();
    botMatch=null;
    players.clear();for(const avatar of remoteAvatars.values())scene.remove(avatar.root);remoteAvatars.clear();
    if(localAvatar)scene.remove(localAvatar.root);
    localAvatar=createAvatar(data.team,name,data.number,true);
    localAvatar.root.position.set(data.x,groundSurfaceHeight(data.x,data.z),data.z);
    snapCamera();
    $('myTeam').textContent=data.team==='blue'?'BẠN: PHE XANH':'BẠN: PHE ĐỎ';
    $('myTeam').className=`my-team ${data.team}`;
    $('roomCode').textContent=data.code;
    updateLobby({room:{hostId:data.hostId,startedAt:null},players:[{id:data.id,name,team:data.team,ready:0}]});
    overlay.classList.add('hidden');matchEnded=false;myAlive=true;hintDismissed=false;previousFlagStates=null;setWrongAttempts(data.wrongAttempts||0);
    setTyped('');syncLoop();
  }catch(err){
    failed=true;status.classList.add('error');status.setAttribute('role','alert');
    status.textContent=err instanceof TypeError?'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.':err.message||'Không thể vào phòng.';
  }finally{
    roomRequestPending=false;$('menuForm').setAttribute('aria-busy','false');
    for(const id of ['createButton','joinButton','botButton','numbersMode','ctfMode','nameInput','joinInput'])$(id).disabled=false;
    button.classList.remove('loading');$('joinButton').textContent='VÀO PHÒNG';selectRule(selectedRule);
    if(!failed)status.hidden=true;
  }
}
function nearestEnemy(number=null){
  if(!session)return null;
  return [...players.values()].filter(p=>p.id!==session.id&&p.team!==session.team&&p.alive&&!p.hidden&&(number===null||p.number===number))
    .map(p=>({...p,distance:Math.hypot(p.x-session.x,p.z-session.z)})).sort((a,b)=>a.distance-b.distance)[0]||null;
}
async function attack(){
  if(!session||session.inLobby||matchEnded||!myAlive)return;
  if(typed.length!==3){showFeedback('NHẬP ĐỦ 3 CHỮ SỐ!');return;}
  const number=Number(typed);setTyped('');
  if(session.mode==='bot'){
    const target=nearestEnemy(number);
    if(!target){
      const hidden=[...players.values()].some(p=>p.team!==session.team&&p.alive&&p.hidden&&p.number===number);
      if(hidden){showFeedback('ĐỐI THỦ ĐANG ẨN NẤP');return;}
      if(!nearestEnemy()){showFeedback('CHƯA CÓ ĐỐI THỦ ĐỂ ĐOÁN');return;}
      setWrongAttempts(wrongAttempts+1);players.get(session.id).wrong_attempts=wrongAttempts;
      const eliminated=wrongAttempts>=3;wrongGuessFeedback(eliminated);
      if(eliminated){const player=players.get(session.id);player.alive=0;player.dead_at=performance.now();player.killer_id=null;player.killer_name='Tự nhập sai 3 lần';dropBotFlag(player,player.dead_at);myAlive=false;showDeath(null,player.killer_name,player.dead_at);}
      else showFeedback(`SAI SỐ · CÒN ${3-wrongAttempts} LẦN THỬ`);
      return;
    }
    const bot=players.get(target.id);
    if(!bot?.alive||!botMatch)return;
    bot.alive=0;bot.dead_at=performance.now();dropBotFlag(bot,bot.dead_at);if(session.rule!=='ctf')botMatch.blue++;
    const avatar=remoteAvatars.get(bot.id);if(avatar)avatar.root.visible=false;
    showFeedback(session.rule==='ctf'?'HẠ GỤC BOT!':'HẠ GỤC BOT! +1 CHO ĐỘI');setTypeOpen(false);updateBotHud(performance.now());return;
  }
  try{const result=await api('attack',{code:session.code,id:session.id,token:session.token,number});setWrongAttempts(result.wrongAttempts);showFeedback(result.scoreAdded?'HẠ GỤC! +1 CHO ĐỘI':'HẠ GỤC ĐỐI THỦ!');setTypeOpen(false);syncLoop();}
  catch(err){
    if(Number.isInteger(err.wrongAttempts)){setWrongAttempts(err.wrongAttempts);wrongGuessFeedback(err.selfEliminated);}
    if(err.selfEliminated){myAlive=false;showDeath(null,'Tự nhập sai 3 lần');}
    showFeedback(err.message||'CHƯA HẠ ĐƯỢC ĐỐI THỦ');
  }
}
function finishMatch(room){
  if(matchEnded)return;matchEnded=true;
  const wasBot=session.mode==='bot';
  const winner=room.blue>room.red?'PHE XANH':room.red>room.blue?'PHE ĐỎ':'HÒA';
  const myWin=(session.team==='blue'&&room.blue>room.red)||(session.team==='red'&&room.red>room.blue);
  $('menuDescription').textContent=`${myWin?'CHIẾN THẮNG! ':''}${winner} ${winner==='HÒA'?'': 'THẮNG'} · ${session.rule==='ctf'?'Cờ':'Tỉ số'} ${room.blue} - ${room.red}. ${wasBot?'Chơi lại với máy hoặc vào phòng bạn bè!':'Tạo phòng mới để chơi tiếp!'}`;
  $('menuForm').style.display='block';
  overlay.classList.remove('hidden');
  resetTools();session=null;botMatch=null;
}
function leaveCurrentRoom(){
  const current=session;
  if(current?.mode==='online')api('leave',{code:current.code,id:current.id,token:current.token}).catch(()=>{});
  resetTools();session=null;botMatch=null;players.clear();$('pausePanel').hidden=true;
  overlay.classList.remove('hidden');$('menuDescription').textContent='Nhìn trán, nhập số, hạ đối thủ. Chọn chế độ để vào trận!';
}
async function setLobbyReady(){
  if(!session?.inLobby||lobbyActionPending)return;
  const current=session;lobbyActionPending=true;
  $('lobbyHint').textContent='Đang cập nhật trạng thái sẵn sàng...';$('lobbyReady').disabled=true;$('lobbyStart').disabled=true;
  let failure='';
  try{
    const result=await api('ready',{code:current.code,id:current.id,token:current.token,ready:!current.ready},10000);
    if(session!==current)return;
    current.ready=result.ready;
    const own=lastLobbyState?.players.find(player=>player.id===current.id);if(own)own.ready=result.ready?1:0;
  }catch(err){failure=err.message||'Không cập nhật được. Hãy thử lại.';}
  finally{lobbyActionPending=false;if(session===current&&lastLobbyState){updateLobby(lastLobbyState);if(failure)$('lobbyHint').textContent=failure;}}
}
async function startLobbyMatch(){
  if(!session?.inLobby||lobbyActionPending||$('lobbyStart').disabled)return;
  const current=session;lobbyActionPending=true;$('lobbyStart').disabled=true;$('lobbyHint').textContent='Đang bắt đầu trận...';
  let failure='';
  try{
    const result=await api('start',{code:current.code,id:current.id,token:current.token},10000);
    if(session!==current)return;
    if(lastLobbyState){const state=lastLobbyState;state.room={...state.room,startedAt:result.startedAt,remaining:matchDuration};updateHud(state);}
    else{current.inLobby=false;$('lobby').hidden=true;}
  }catch(err){failure=err.message||'Chưa thể bắt đầu trận.';}
  finally{lobbyActionPending=false;if(session===current&&current.inLobby&&lastLobbyState){updateLobby(lastLobbyState);if(failure)$('lobbyHint').textContent=failure;}}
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
  if(open)setToolsOpen(false);
  $('attackControl').hidden=!open;
  $('typeTrigger').classList.toggle('active',open);
}
function setToolsOpen(open){
  if(open)setTypeOpen(false);
  $('hotbar').hidden=!open;
  $('toolsTrigger').classList.toggle('active',open);
  $('toolsTrigger').setAttribute('aria-expanded',String(open));
}
function startJump(){
  if(session&&!session.inLobby&&myAlive&&!session.hide&&performance.now()-jumpStarted>730)jumpStarted=performance.now();
}
function toggleBinocular(){
  if(!session||!myAlive)return;
  if(!inventory.binocular){showFeedback('TÌM VÀ NHẶT ỐNG NHÒM TRÊN BẢN ĐỒ');return;}
  setToolsOpen(false);
  binocularActive=!binocularActive;
  $('binocularView').hidden=!binocularActive;
  $('binocularButton').classList.toggle('active',binocularActive);
  camera.fov=binocularActive?27:68;camera.updateProjectionMatrix();
  showFeedback(binocularActive?'ĐANG DÙNG ỐNG NHÒM':'ĐÃ CẤT ỐNG NHÒM');
}
function showPhoto(index){
  if(!photos.length){$('photoImage').removeAttribute('src');$('photoCaption').textContent='Chưa có ảnh nào. Hãy hướng máy ảnh về một nhân vật.';$('downloadPhoto').hidden=true;return;}
  photoIndex=(index+photos.length)%photos.length;
  const photo=photos[photoIndex];
  $('photoImage').src=photo.src;
  $('photoCaption').textContent=`${photo.name} · Ảnh ${photoIndex+1}/${photos.length}`;
  $('downloadPhoto').href=photo.src;$('downloadPhoto').hidden=false;
  $('downloadPhoto').download=`tran-dau-anh-${photoIndex+1}.png`;
}
function takePhoto(){
  if(!session||!myAlive)return;
  if(!inventory.camera){showFeedback('TÌM VÀ NHẶT MÁY ẢNH TRÊN BẢN ĐỒ');return;}
  setToolsOpen(false);
  if(performance.now()-lastPhotoAt<800){showFeedback('MÁY ẢNH ĐANG SẴN SÀNG LẠI');return;}
  const candidates=[...players.values()].filter(p=>p.id!==session.id&&p.alive&&!(p.hidden&&p.team!==session.team))
    .map(p=>{
      const point=new THREE.Vector3(p.x,groundSurfaceHeight(p.x,p.z)+2.3,p.z).project(camera);
      return {p,point,distance:Math.hypot(p.x-session.x,p.z-session.z)};
    }).filter(item=>item.distance<=(binocularActive?45:30)&&item.point.z<1&&item.point.z>-1&&Math.abs(item.point.x)<.92&&Math.abs(item.point.y)<.82&&faceVisibleToViewer(item.p,session.x,session.z)&&hasSightLine(session.x,session.z,item.p.x,item.p.z))
    .sort((a,b)=>(Math.abs(a.point.x)+Math.abs(a.point.y)*.7+a.distance*.006)-(Math.abs(b.point.x)+Math.abs(b.point.y)*.7+b.distance*.006));
  const target=candidates[0];
  if(!target){showFeedback('NHÌN VỀ MẶT NHÂN VẬT RỒI NHẤN CHỤP');return;}
  renderer.render(scene,camera);
  const source=renderer.domElement;
  const px=(target.point.x*.5+.5)*source.width,py=(-target.point.y*.5+.5)*source.height;
  const targetY=groundSurfaceHeight(target.p.x,target.p.z);
  const headTop=new THREE.Vector3(target.p.x,targetY+2.78,target.p.z).project(camera);
  const headBottom=new THREE.Vector3(target.p.x,targetY+1.83,target.p.z).project(camera);
  const headPixels=Math.abs(headTop.y-headBottom.y)*source.height/2;
  const size=Math.max(64,Math.min(220,headPixels*1.85));
  const photoCanvas=document.createElement('canvas');photoCanvas.width=320;photoCanvas.height=320;
  const context=photoCanvas.getContext('2d');
  context.drawImage(source,Math.max(0,Math.min(source.width-size,px-size/2)),Math.max(0,Math.min(source.height-size,py-size*.44)),size,size,0,0,320,320);
  context.fillStyle='#10233acc';context.fillRect(0,276,320,44);
  context.fillStyle='#fff';context.font='bold 23px Arial';context.fillText(target.p.name,14,305,292);
  const src=photoCanvas.toDataURL('image/png');
  photos.push({src,name:target.p.name});
  if(photos.length>12)photos.shift();
  lastPhotoAt=performance.now();$('photoCount').textContent=`ẢNH ${photos.length}`;
  $('app').classList.remove('camera-flash');void $('app').offsetWidth;$('app').classList.add('camera-flash');
  setTimeout(()=>$('app').classList.remove('camera-flash'),300);
  if(navigator.vibrate)navigator.vibrate(25);
  showFeedback('ĐÃ CHỤP! XEM TRONG ALBUM');
}
function resetTools(){
  binocularActive=false;sprintActive=false;paused=false;
  matchEndAt=0;matchStartedAt=null;lastLobbyState=null;lobbyActionPending=false;$('lobby').hidden=true;
  clearDeath();
  sprintPointers.clear();$('sprintButton').classList.remove('active');$('jumpButton').classList.remove('active');flagStates=null;previousFlagStates=null;$('ctfObjective').hidden=true;
  wasInWater=false;$('app').classList.remove('in-water','wrong-guess');
  inventory.camera=false;inventory.binocular=false;updateInventoryUI();clearPickups();
  $('binocularView').hidden=true;$('binocularButton').classList.remove('active');
  $('photoPanel').hidden=true;$('pausePanel').hidden=true;
  setTypeOpen(false);setToolsOpen(false);applyHideState(false);
  if(camera){camera.fov=68;camera.updateProjectionMatrix();}
  lookPointerId=null;
}
joystick.addEventListener('pointerdown',event=>{if(!session||pointerId!==null)return;pointerId=event.pointerId;joystick.setPointerCapture(pointerId);updateJoystick(event);});
joystick.addEventListener('pointermove',event=>{if(event.pointerId===pointerId)updateJoystick(event);});
joystick.addEventListener('pointerup',event=>{if(event.pointerId===pointerId)resetJoystick();});
joystick.addEventListener('pointercancel',resetJoystick);
document.querySelectorAll('[data-digit]').forEach(button=>button.addEventListener('click',()=>{if(!session)return;if(typed.length<3)setTyped(typed+button.dataset.digit);}));
$('keyDelete').addEventListener('click',()=>setTyped(typed.slice(0,-1)));
$('clearButton').addEventListener('click',()=>setTyped(typed.slice(0,-1)));
$('attackButton').addEventListener('click',attack);
$('typeTrigger').addEventListener('click',()=>setTypeOpen($('attackControl').hidden));
$('toolsTrigger').addEventListener('click',()=>setToolsOpen($('hotbar').hidden));
$('closeTypeButton').addEventListener('click',()=>setTypeOpen(false));
$('cameraButton').addEventListener('click',takePhoto);
$('quickCamera').addEventListener('click',takePhoto);
$('binocularButton').addEventListener('click',toggleBinocular);
$('hideButton').addEventListener('click',toggleHide);
$('albumButton').addEventListener('click',()=>{if(!photos.length){showFeedback('CHƯA CÓ ẢNH · DÙNG MÁY ẢNH');return;}showPhoto(photos.length-1);$('photoPanel').hidden=false;if(session?.mode==='bot')paused=true;});
$('photoClose').addEventListener('click',()=>{$('photoPanel').hidden=true;paused=false;});
$('photoPrev').addEventListener('click',()=>showPhoto(photoIndex-1));
$('photoNext').addEventListener('click',()=>showPhoto(photoIndex+1));
$('menuButton').addEventListener('click',()=>{if(!session)return;$('pausePanel').hidden=false;if(session.mode==='bot')paused=true;});
$('resumeButton').addEventListener('click',()=>{$('pausePanel').hidden=true;paused=false;});
$('leaveButton').addEventListener('click',leaveCurrentRoom);
$('lobbyLeave').addEventListener('click',leaveCurrentRoom);
$('lobbyReady').addEventListener('click',setLobbyReady);
$('lobbyStart').addEventListener('click',startLobbyMatch);
$('lobbyCopy').addEventListener('click',async()=>{if(!session?.inLobby)return;try{await navigator.clipboard.writeText(session.code);$('lobbyHint').textContent='Đã sao chép mã phòng. Gửi cho bạn bè để vào cùng!';}catch{$('lobbyHint').textContent=`Mã phòng của bạn: ${session.code}`;}});
function updateSprintHeld(){sprintActive=sprintPointers.size>0||keys.has('shift');$('sprintButton').classList.toggle('active',sprintActive);}
$('jumpButton').addEventListener('pointerdown',event=>{event.preventDefault();startJump();});
$('jumpButton').addEventListener('click',event=>{if(event.detail===0)startJump();});
$('sprintButton').addEventListener('pointerdown',event=>{event.preventDefault();sprintPointers.add(event.pointerId);$('sprintButton').setPointerCapture(event.pointerId);updateSprintHeld();});
for(const eventName of ['pointerup','pointercancel','lostpointercapture'])$('sprintButton').addEventListener(eventName,event=>{sprintPointers.delete(event.pointerId);updateSprintHeld();});
function selectRule(rule){
  selectedRule=rule;
  for(const mode of ['numbers','ctf']){const button=$(mode+'Mode');button.classList.toggle('selected',mode===rule);button.setAttribute('aria-pressed',String(mode===rule));}
  $('botButton').innerHTML=rule==='ctf'?'CƯỚP CỜ VỚI MÁY <span>◆</span>':'CHƠI VỚI MÁY <span>◆</span>';
  $('createButton').textContent=rule==='ctf'?'TẠO PHÒNG CƯỚP CỜ':'TẠO PHÒNG MỚI';
}
$('numbersMode').addEventListener('click',()=>selectRule('numbers'));
$('ctfMode').addEventListener('click',()=>selectRule('ctf'));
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
  else if(event.key===' '){event.preventDefault();startJump();}
  else if(event.key==='Shift'){keys.add('shift');updateSprintHeld();}
  else if(event.key==='Escape'){setTypeOpen(false);$('photoPanel').hidden=true;$('pausePanel').hidden=true;paused=false;}
});
document.addEventListener('keyup',event=>{keys.delete(event.key.toLowerCase());if(event.key==='Shift')updateSprintHeld();});
addEventListener('blur',()=>{keys.clear();sprintPointers.clear();updateSprintHeld();resetJoystick();});

function drawMinimap(){
  const c=mapCtx;c.clearRect(0,0,112,112);
  const scale=102/worldSize,toX=x=>56+x*scale,toZ=z=>56+z*scale;
  c.fillStyle='#75b565';c.fillRect(5,5,102,102);
  for(const hill of elevationZones){
    c.fillStyle='#4e8e5a';c.globalAlpha=.45;c.beginPath();c.ellipse(toX(hill.x),toZ(hill.z),hill.rx*scale*.7,hill.rz*scale*.7,0,0,Math.PI*2);c.fill();
    c.strokeStyle='#d5e2a2';c.globalAlpha=.75;c.lineWidth=1;c.beginPath();c.ellipse(toX(hill.x),toZ(hill.z),hill.rx*scale*.38,hill.rz*scale*.38,0,0,Math.PI*2);c.stroke();
  }
  c.globalAlpha=1;
  c.fillStyle='#c8b99d';c.fillRect(53,5,6,102);c.fillRect(20,toZ(-24)-2,72,4);c.fillRect(20,toZ(24)-2,72,4);
  c.fillStyle='#58aade';c.fillRect(toX(10)-3,toZ(-35),6,70*scale);
  c.fillStyle='#b5875f';for(const bridgeZ of bridgeCenters)c.fillRect(toX(10)-4,toZ(bridgeZ)-2,8,4);
  c.fillStyle='#b5875f';for(const h of houses)c.fillRect(toX(h.x)-3,toZ(h.z)-3,6,6);
  for(const landmark of mapLandmarks){c.fillStyle=landmark.color;c.fillRect(toX(landmark.x)-2,toZ(landmark.z)-2,landmark.size*.65,landmark.size*.65);}
  c.strokeStyle='#dcebc9';c.lineWidth=2;c.strokeRect(5,5,102,102);
  for(const o of obstacles){c.fillStyle='#315f46';c.fillRect(toX(o.x)-1,toZ(o.z)-1,2,2);}
  const currentTime=Date.now()+serverClockOffset;
  for(const item of pickupItems.values()){
    if(item.availableAt>currentTime||inventory[item.type])continue;
    c.fillStyle=item.type==='camera'?'#ffe16c':'#88ddff';
    c.fillRect(toX(item.x)-2,toZ(item.z)-2,4,4);
    c.strokeStyle='#17304d';c.lineWidth=1;c.strokeRect(toX(item.x)-2,toZ(item.z)-2,4,4);
  }
  if(session?.rule==='ctf'&&flagStates)for(const team of ['blue','red']){
    const flag=flagStates[team],carrier=flag.carrierId&&players.get(flag.carrierId);
    const x=carrier?.x??flag.x,z=carrier?.z??flag.z;
    c.fillStyle=team==='blue'?'#238ed8':'#e05d60';
    c.fillRect(toX(x)-3,toZ(z)-5,6,7);
    c.strokeStyle='#fff7d2';c.lineWidth=1.5;c.strokeRect(toX(x)-3,toZ(z)-5,6,7);
  }
  for(const p of players.values()){
    if(!p.alive||(p.hidden&&p.team!==session?.team))continue;
    if(p.id!==session?.id&&Math.hypot(p.x-session.x,p.z-session.z)>(binocularActive?45:inventory.camera?30:18))continue;
    c.beginPath();c.arc(toX(p.x),toZ(p.z),p.id===session?.id?4:3,0,Math.PI*2);
    c.fillStyle=p.id===session?.id?'#ffeb74':p.team==='blue'?'#59c7ff':'#ff8780';c.fill();
    c.strokeStyle='#17304d';c.lineWidth=1;c.stroke();
  }
}
function frame(time){
  const dt=Math.min((time-lastFrame)/1000,.05);lastFrame=time;
  if(windmillRotor)windmillRotor.rotation.z+=dt*.38;
  if(waterMaterial)waterMaterial.map.offset.y=(waterMaterial.map.offset.y+dt*.028)%1;
  animateSplashes(dt);
  if(session?.mode==='bot'){
    if(paused&&botMatch){botMatch.startedAt+=dt*1000;if(matchEndAt)matchEndAt+=dt*1000;if(time-botMatch.lastHud>200)updateBotHud(time);}
    else advanceBots(dt,time);
  }
  if(session&&localAvatar){
    const strafe=joyX+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0);
    const advance=-joyY+(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0);
    let dx=-Math.cos(viewYaw)*strafe+Math.sin(viewYaw)*advance;
    let dz=Math.sin(viewYaw)*strafe+Math.cos(viewYaw)*advance;
    const len=Math.hypot(dx,dz);if(len>1){dx/=len;dz/=len;}
    const moving=myAlive&&len>.05&&!matchEnded&&!paused&&!session.inLobby;
    const sprinting=moving&&(sprintActive||Math.hypot(joyX,joyY)>.88);
    $('sprintButton').classList.toggle('active',sprinting||sprintPointers.size>0);
    if(moving){
      const step=(sprinting?9.1:6.4)*dt*(inRiver(session.x,session.z)?.54:1);
      if(canMove(session.x+dx*step,session.z))session.x+=dx*step;
      if(canMove(session.x,session.z+dz*step))session.z+=dz*step;
      localAvatar.walk+=dt*(sprinting?16:11);
      if(!hintDismissed){hintDismissed=true;$('centerHint').classList.add('hidden');}
    }else localAvatar.walk=0;
    if(session.hide&&!insideHouse(session.x,session.z))applyHideState(false);
    $('hideButton').classList.toggle('available',insideHouse(session.x,session.z));
    const jumpProgress=(time-jumpStarted)/730;
    const airborne=jumpProgress>=0&&jumpProgress<=1;
    $('jumpButton').classList.toggle('active',airborne);
    const jumpY=airborne?Math.sin(jumpProgress*Math.PI)*1.13:0;
    if(wasAirborne&&!airborne)landingDip=.18;
    wasAirborne=airborne;landingDip=Math.max(0,landingDip-dt*.65);
    const wet=inRiver(session.x,session.z);
    if(wet!==wasInWater){wasInWater=wet;if(wet){showFeedback('ĐANG LỘI QUA SÔNG · DI CHUYỂN CHẬM');if(navigator.vibrate)navigator.vibrate(15);}}
    $('app').classList.toggle('in-water',wet);
    if(wet&&moving&&time-lastSplashAt>360){lastSplashAt=time;spawnSplash(session.x,session.z);}
    const groundY=groundSurfaceHeight(session.x,session.z);
    cameraGroundY+=(groundY-cameraGroundY)*Math.min(1,dt*10);
    localAvatar.root.position.set(session.x,groundY+jumpY,session.z);
    session.rot=viewYaw;
    localAvatar.root.visible=false;
    localAvatar.body.rotation.y=session.rot;
    localAvatar.body.rotation.x=sprinting?-.11:moving?-.04:0;
    localAvatar.body.rotation.z=moving?Math.max(-.08,Math.min(.08,strafe*.045)):0;
    const swing=Math.sin(localAvatar.walk)*(sprinting?.7:.48);
    localAvatar.leftLeg.rotation.x=swing;localAvatar.rightLeg.rotation.x=-swing;
    localAvatar.leftArm.rotation.x=-swing;localAvatar.rightArm.rotation.x=swing;
    const bob=moving&&!airborne?Math.abs(Math.sin(localAvatar.walk))*(sprinting?.11:.065):0;
    const eyeY=cameraGroundY+2.34+jumpY+bob-landingDip;
    camera.position.set(session.x,eyeY,session.z);
    aimCamera(eyeY);
    camera.rotateZ(moving?Math.sin(localAvatar.walk*.5)*.013+Math.max(-.025,Math.min(.025,strafe*.018)):0);
    const targetFov=binocularActive?27:sprinting?75:68;
    if(Math.abs(camera.fov-targetFov)>.05){camera.fov+=(targetFov-camera.fov)*Math.min(1,dt*6);camera.updateProjectionMatrix();}
    for(const house of houses){const nearby=Math.abs(session.x-house.x)<2.35&&Math.abs(session.z-house.z)<2.1;for(const roof of house.roofs)roof.material.opacity=nearby?0.16:1;house.roofDetail.visible=!nearby;}
    const remaining=matchEndAt?Math.max(0,matchEndAt-time):matchDuration;
    const seconds=Math.ceil(remaining/1000);$('matchClock').textContent=session.inLobby?'--:--':`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
  }
  for(const [id,avatar] of remoteAvatars){
    const row=players.get(id);
    if(session&&row){
      const distance=Math.hypot(session.x-row.x,session.z-row.z);
      avatar.root.visible=Boolean(row.alive)&&((!myAlive&&id===killerViewId)||(!(row.hidden&&row.team!==session.team)&&distance<=(binocularActive?45:inventory.camera?30:18)));
    }
    if(avatar.destX!==undefined){
      const beforeX=avatar.root.position.x,beforeZ=avatar.root.position.z;
      const age=avatar.lastSnapshotAt===undefined?0:Math.max(0,(time-avatar.lastSnapshotAt)/1000);
      const lookAhead=Math.min(age,.55);
      const targetX=avatar.destX+(avatar.velocityX||0)*lookAhead;
      const targetZ=avatar.destZ+(avatar.velocityZ||0)*lookAhead;
      const smoothing=1-Math.exp(-10*dt);
      avatar.root.position.x+=(targetX-beforeX)*smoothing;
      avatar.root.position.z+=(targetZ-beforeZ)*smoothing;
      avatar.root.position.y+=(groundSurfaceHeight(avatar.root.position.x,avatar.root.position.z)-avatar.root.position.y)*Math.min(1,dt*9);
      const turn=Math.atan2(Math.sin(avatar.destRot-avatar.body.rotation.y),Math.cos(avatar.destRot-avatar.body.rotation.y));
      avatar.body.rotation.y+=turn*smoothing;
      const moving=Math.hypot(avatar.destX-beforeX,avatar.destZ-beforeZ)>.04;
      avatar.walk=moving?avatar.walk+dt*10:0;
      avatar.body.position.y=moving?Math.abs(Math.sin(avatar.walk))*.06:0;
      avatar.body.rotation.x=moving?-.045:0;
      const swing=Math.sin(avatar.walk)*.54;
      avatar.leftLeg.rotation.x=swing;avatar.rightLeg.rotation.x=-swing;
      avatar.leftArm.rotation.x=-swing;avatar.rightArm.rotation.x=swing;
    }
  }
  if(session&&!myAlive&&deathSequenceStartedAt!==-Infinity){
    const elapsed=time-deathSequenceStartedAt;
    const fall=smooth01(Math.min(1,elapsed/900));
    const ground=groundSurfaceHeight(session.x,session.z);
    const killer=killerViewId&&players.get(killerViewId);
    const showFallenAvatar=elapsed<deathRevealDelay||!killer?.alive;
    localAvatar.root.visible=showFallenAvatar;
    if(showFallenAvatar){
      localAvatar.root.position.set(session.x,ground,session.z);
      localAvatar.body.rotation.y=deathFacing;
      localAvatar.body.rotation.x=-fall*1.25;
      localAvatar.body.rotation.z=fall*.22;
      localAvatar.body.position.y=-fall*.12;
      localAvatar.leftArm.rotation.x=-fall*.7;
      localAvatar.rightArm.rotation.x=fall*.7;
      localAvatar.leftLeg.rotation.x=fall*.28;
      localAvatar.rightLeg.rotation.x=-fall*.2;
      camera.position.set(session.x+Math.sin(deathFacing)*5.2+Math.cos(deathFacing)*1.6,ground+3.15-fall*.35,session.z+Math.cos(deathFacing)*5.2-Math.sin(deathFacing)*1.6);
      camera.lookAt(session.x,ground+1.45-fall*.5,session.z);
    }
    if(elapsed>=deathRevealDelay){
      $('deathImpact').hidden=true;$('respawn').hidden=false;
      if(killer?.alive){
        const avatar=remoteAvatars.get(killerViewId),x=avatar?.root.position.x??killer.x,z=avatar?.root.position.z??killer.z;
        const targetGround=groundSurfaceHeight(x,z),angle=killer.rot||0;
        camera.position.set(x+Math.sin(angle)*3.4,targetGround+3.05,z+Math.cos(angle)*3.4);
        camera.lookAt(x,targetGround+2.0,z);
      }
    }
    const remaining=Math.max(0,respawnDuration-(time-deathStartedAt));
    $('respawnCountdown').textContent=remaining>0?`HỒI SINH SAU ${Math.ceil(remaining/1000)} GIÂY`:'ĐANG HỒI SINH...';
  }
  animatePickups(time);
  updateFlagVisuals(time);
  collectNearbyPickup(time);
  if(time-lastMapDraw>150){drawMinimap();lastMapDraw=time;}
  renderer.render(scene,camera);
  requestAnimationFrame(frame);
}
try{buildWorld();requestAnimationFrame(frame);}catch(err){console.error(err);$('formError').textContent='Thiết bị này chưa hỗ trợ WebGL để chạy game 3D.';}
