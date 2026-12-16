const {createCanvas}=require('@napi-rs/canvas'),fs=require('fs')
const defs={},pics={},ids=[],steel='52657a',dark='253344',cream='ece6d6',red='d34735',teal='24948b',gold='f3aa34',wood='ad7245',lime='7aaf53',blue='4281c4',ice='9edfe4'
let g,W,D,S
const P=(x,y,z)=>[(x-y)*S,(x+y)*S/2-z*S*1.12]
function shade(c,k){return '#'+c.match(/../g).map(a=>Math.min(255,Math.round(parseInt(a,16)*k)).toString(16).padStart(2,'0')).join('')}
function face(c,...pts){g.beginPath();for(let p of pts)g.lineTo(...P(...p));g.closePath();g.fillStyle=c;g.fill();g.lineWidth=.85;g.strokeStyle='#15233748';g.stroke()}
function B(x,y,z,w,d,h,c){let X=x+w,Y=y+d,Z=z+h
face(shade(c,.67),[X,y,z],[X,Y,z],[X,Y,Z],[X,y,Z]);face(shade(c,.93),[x,Y,z],[X,Y,z],[X,Y,Z],[x,Y,Z]);face(shade(c,1.15),[x,y,Z],[X,y,Z],[X,Y,Z],[x,Y,Z]);g.beginPath();g.moveTo(...P(x,Y,Z));g.lineTo(...P(X,Y,Z));g.lineTo(...P(X,y,Z));g.strokeStyle='#ffffff55';g.stroke()}
function A(z,h,c,inset=0){B(inset,inset,z,W-2*inset,D-2*inset,h,c)}
function F(x,z,w,h,c){B(x,D,z,w,.012,h,c)}
function label(str,z,size,c='ffffff'){g.save();g.translate(...P(W/2,D+.025,z));g.transform(1,.5,0,1.12,0,0);g.fillStyle='#'+c;g.font='bold '+S*size+'px DejaVu Sans';g.textAlign='center';g.fillText(str,0,0,W*S*.88);g.restore()}
function prop(id,w,d,h,fn,interact=null,solid=true){W=w;D=d;S=Math.max(118,Math.ceil(170/(w+d)));let a=Math.ceil(d*S)+9,b=Math.ceil((w+d)*S/2+1.12*S*h)+10,cv=createCanvas(a+Math.ceil(w*S)+9,b+10);g=cv.getContext('2d');g.translate(a,b-(w+d)*S/2);g.lineJoin='round';fn()
let file='roadside/'+id+'.png';fs.writeFileSync(file,cv.toBuffer('image/png'));ids.push(id);pics[id]=cv;defs['props.rs_'+id]={file,w:cv.width,h:cv.height,anchor:[Math.round(a+(W-D)*S),b],ground:[w,d],footprint:[w,d],fit:'height',height:cv.height/(S*1.12),solid,interact,places:['street','store','workplace'],faces:'SE',views:['SE'],flags:['one view'],source:'Roadside'}}
function cross(x,z,r){F(x-r,z-r*.3,r*2,r*.6,cream);F(x-r*.3,z-r,r*.6,r*2,cream)}
prop('fuel_pump',.86,.56,1.76,()=>{A(0,.13,dark);A(.13,.75,red,.04);A(.88,.87,cream);F(.08,1.17,.7,.39,dark);label('88.90',1.28,.155,ice);F(.08,.97,.32,.11,gold);F(.57,.97,.2,.11,teal);A(1.64,.12,red);for(let i=0;i<3;i++)B(.86,.08+i*.1,1.12,.02,.04,.32,steel);B(.79,.24,.47,.05,.055,.57,dark)},'use')
prop('canopy',5,2.6,3.25,()=>{for(let x of [.45,4.32]){B(x,1.1,0,.23,.4,3,cream);B(x-.05,1.05,0,.33,.5,.58,red)}A(2.9,.13,steel);A(3.03,.22,red);F(0,3.04,5,.045,gold);label('NORTH   •   FUEL',3.10,.12)},null,false)
prop('fuel_sign',1.28,.24,3.4,()=>{A(0,.15,steel);B(.52,.04,.15,.24,.16,2,dark);A(1.55,1.85,dark);A(2.91,.49,red);label('FUEL',3.03,.31);['167.9','158.9','149.9'].forEach((t,i)=>{F(.09,1.66+.41*i,1.1,.36,steel);label(t,1.73+.41*i,.26,i==2?'c5ff89':'ffffff')})})
for(let [id,c,t] of [['soda',red,'FIZZ'],['water',blue,'AQUA'],['snacks',gold,'BITES']])prop(id+'_machine',1,.74,1.93,()=>{A(0,.1,dark);A(.1,1.83,c);F(.05,.54,.7,1.02,dark);for(let j=0;j<3;j++){for(let i=0;i<5;i++)F(.09+.13*i,.62+j*.31,.09,.21,[ice,red,gold,lime,cream][(i+j)%5]);F(.06,.56+j*.31,.68,.045,steel)}F(.8,.89,.15,.49,dark);F(.82,1.2,.11,.09,ice);F(.18,.21,.5,.2,dark);label(t,1.65,.23)},'buy')
for(let [id,c,t] of [['medical',red,''],['tools',steel,'TOOLS'],['parcel',teal,'POST'],['staff',blue,'STAFF']])prop(id+'_locker',.85,.56,1.85,()=>{A(0,.11,dark);A(.11,1.74,c);for(let i of [.04,.44]){F(i,.16,.37,1.29,shade(c,1.1).slice(1));for(let j=0;j<4;j++)F(i+.065,1.22+j*.05,.24,.023,dark);F(i+.04,.74,.04,.2,dark)}if(t)label(t,1.58,.155);else cross(.425,1.64,.15)},'search')
for(let [id,c] of [['grocery',wood],['hardware',steel],['pharmacy',teal]])prop(id+'_shelf',1.8,.54,1.85,()=>{B(0,0,0,W,.06,1.83,c);for(let x of [0,1.74])B(x,0,0,.06,D,1.84,c);for(let j=0;j<4;j++){let z=.08+j*.43;A(z,.07,c);for(let i=0;i<7;i++){let h=.18+(i*7+j*3)%4*.042;B(.105+i*.23,.15,z+.07,.2,.32,h,[cream,red,gold,teal,blue,lime][(i+j)%6]);B(.13+i*.23,.47,z+.12,.15,.01,.06,cream)}F(.7,z,.23,.06,gold)}A(1.78,.07,c)},'search')
prop('checkout',2,.86,1.42,()=>{A(0,.1,dark);A(.1,.86,teal);A(.96,.1,cream);B(.24,.14,1.06,.62,.52,.13,dark);B(.28,.19,1.19,.54,.14,.23,steel);B(.31,.33,1.23,.48,.02,.14,ice);B(1.1,.09,1.06,.78,.68,.02,dark);label('OPEN',.42,.24)},'buy')
prop('ice_chest',1.62,.8,1.07,()=>{A(0,.12,dark);A(.12,.84,cream);A(.96,.11,blue);for(let i of [.06,.84])B(i,.06,1.07,.72,.68,.018,ice);label('ICE',.35,.43,blue)},'search')
for(let [id,c] of [['produce',lime],['oranges',gold],['apples',red]])prop(id+'_bin',1.2,.84,.86,()=>{A(0,.7,wood,.05);for(let j=0;j<4;j++)A(.04+.17*j,.13,'c68f58');for(let i=0;i<5;i++)for(let j=0;j<3;j++){let x=.1+i*.21,y=.1+j*.23;B(x,y,.7,.18,.18,.13,c);B(x+.05,y+.05,.83,.06,.035,.03,'486437')}},'search')
for(let [id,c] of [['cargo',wood],['supply',teal],['freight',steel]])prop(id+'_crate',1.1,.92,.86,()=>{A(0,.78,c);for(let z of [.03,.67])A(z,.09,dark);for(let x of [.06,.94]){F(x,0,.09,.78,steel);B(x,0,.78,.09,D,.08,steel)}F(.32,.25,.38,.25,cream);label('↑ ↑',.31,.15,dark)},'search')
for(let [id,c] of [['hazard',gold],['road',red],['concrete',steel]])prop(id+'_block',2,.52,.85,()=>{A(0,.21,'848d94');A(.21,.61,c,.095);for(let i=0;i<6;i++){let x=.12+i*.294;face(id=='hazard'?'#252b37':'#eaeae2',[x,.43,.28],[x+.14,.43,.28],[x+.26,.43,.75],[x+.12,.43,.75])}})
for(let [id,c,t] of [['gate',steel,'KEEP OUT'],['yard',teal,''],['danger',red,'DANGER']])prop(id+'_panel',2.4,.16,2,()=>{for(let i=0;i<12;i++)B(i*.2,.04,.1,.186,.07,1.78,c);for(let z of [.19,1.71])A(z,.09,dark);for(let x of [0,2.26])B(x,0,0,.14,D,2,steel);if(t){F(.63,.85,1.14,.41,cream);label(t,.97,.16,dark)}})
prop('loading_bay',3.6,1,3.1,()=>{A(0,3.1,steel);F(.28,0,3.04,2.59,dark);for(let j=0;j<16;j++)F(.36,.02+j*.155,2.88,.142,'98a4ad');F(.3,2.68,3,.34,dark);label('RECEIVING    02',2.75,.19);for(let x of [.06,3.37])F(x,0,.16,.82,gold)},'enter')
prop('service_door',1.35,.22,2.45,()=>{A(0,2.45,steel);F(.1,0,1.15,2.26,teal);F(.23,1.2,.88,.81,dark);F(.29,1.26,.76,.69,ice);F(.95,.9,.19,.07,cream)},'enter')
prop('pallet',1.4,1,.18,()=>{for(let x of [0,.65,1.3])B(x,0,0,.1,1,.12,wood);for(let i=0;i<6;i++)B(0,.17*i,.12,W,.145,.06,'cf9968')},null,false)
for(let [id,c,t] of [['medkit',red,'+'],['toolbox',gold,''],['battery',steel,'12V'],['rations',wood,'FOOD'],['radio',dark,'FM'],['cooler',blue,''],['cashbox',teal,'$'],['parcel',wood,'↑↑']])prop(id,.54,.32,.38,()=>{A(0,.24,c);A(.24,.025,dark);A(.265,.045,c);if(id=='parcel')B(.23,0,.31,.08,D,.01,cream);else{for(let x of [.15,.36])B(x,.14,.31,.03,.06,.06,dark);B(.15,.14,.36,.24,.06,.02,dark)}if(t=='+')cross(.27,.125,.095);else if(t)label(t,.055,.14);else F(.22,.19,.1,.09,cream)},'pickup',false)
for(let [id,c] of [['water_bottle',blue],['juice',gold],['detergent',teal],['medicine',red]])prop(id,.16,.16,.34,()=>{A(0,.25,c,.01);A(.08,.11,cream);A(.25,.05,c,.03);A(.30,.04,dark,.04)},'pickup',false)
fs.writeFileSync('objects.add.json',JSON.stringify({objects:defs},null,2))
let map=['loading_bay 2 .9','service_door 4.8 .65','medical_locker 6 .8','soda_machine 7.5 .9','snacks_machine 8.6 .9','ice_chest 10.5 .9','supply_crate 1 2.4','cargo_crate 2.3 2.4','pallet 1 3.5','toolbox 2.5 3.4','produce_bin 7 3.5','apples_bin 8.3 3.5','oranges_bin 9.6 3.5','checkout 10.3 5.4','fuel_sign 1 7','fuel_pump 3 7.2','fuel_pump 5.7 7.2','canopy 4.4 6.25','road_block 10.6 8.8','hazard_block 8 8.8','medkit 9.3 8','water_bottle 6.5 5']
for(let i=0;i<5;i++)map.push('yard_panel '+(1.2+i*2.4)+' .1')
map=map.map(t=>{let [n,x,y]=t.split(' ');return{id:'props.rs_'+n,x:+x,y:+y}})
fs.writeFileSync('NorthFuel.json',JSON.stringify({width:12,depth:10,spawn:[5,9],objects:map},null,2))
let scene=createCanvas(1500,1010);g=scene.getContext('2d');g.fillStyle='#172434';g.fillRect(0,0,1500,1010);g.translate(690,215);S=62
for(let i=0;i<12;i++)for(let j=0;j<10;j++)B(i,j,-.27,1,1,.27,j<5?'93999c':'515e6c')
for(let i=0;i<12;i++)B(i,4.95,0,.99,.06,.01,gold)
for(let x of [1.8,4.4,6.9,9.5])B(x,7.5,0,.055,2.1,.01,cream)
for(let {id,x,y} of map.sort((a,b)=>a.x+a.y-b.x-b.y)){
let q=defs[id],im=pics[id.slice(9)],s=q.height*S*1.12/q.h,[fx,fy]=P(x+q.ground[0]/2,y+q.ground[1]/2,0),[cx,cy]=P(x,y,0)
g.fillStyle='#10172742';g.beginPath();g.ellipse(cx,cy,(q.ground[0]+q.ground[1])*S*.52,(q.ground[0]+q.ground[1])*S*.23,0,0,Math.PI*2);g.fill()
g.drawImage(im,fx-q.anchor[0]*s,fy-q.anchor[1]*s,q.w*s,q.h*s)}
g.resetTransform();g.fillStyle='#ffbb54';g.font='bold 19px DejaVu Sans';g.fillText('OPEN DISTRICT    /    MAP KIT   01',55,64);g.font='bold 48px DejaVu Sans';g.fillStyle='white';g.fillText('North Fuel',51,122)
fs.writeFileSync('../North-Fuel.png',scene.toBuffer('image/png'))
let page=createCanvas(1440,Math.ceil(ids.length/6)*212);g=page.getContext('2d');g.fillStyle='#e9eef3';g.fillRect(0,0,page.width,page.height)
ids.forEach((id,i)=>{let im=pics[id],x=i%6*240+120,y=Math.floor(i/6)*212,s=Math.min(210/im.width,164/im.height);g.drawImage(im,x-im.width*s/2,y+174-im.height*s,im.width*s,im.height*s);g.fillStyle='#24384a';g.font='bold 16px DejaVu Sans';g.textAlign='center';g.fillText(id,x,y+195);let px=im.getContext('2d').getImageData(0,0,im.width,im.height).data;if(px[3]||!px.some((n,k)=>k%4==3&&n))throw Error(id)})
fs.writeFileSync('Catalog.png',page.toBuffer('image/png'));console.log(ids.length,map.length)
