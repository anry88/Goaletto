const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const assets = join(__dirname, "../../src/goaletto/miniapp/static");
const context = vm.createContext({
  document:{querySelector:() => ({})},
  window:{matchMedia:() => ({matches:false})},
  createLivePitch:() => null,
});
for (const file of ["live-motion.js", "live.js"]) {
  vm.runInContext(readFileSync(join(assets,file),"utf8"),context);
}
const movement = vm.runInContext("createLiveMovement",context);
const nextCue = vm.runInContext("nextPitchCue",context);
const words = vm.runInContext("liveWords",context);
const liveText = vm.runInContext("liveText",context);
const opposition = side => side==="home" ? "away" : "home";
const formation = new Map(
  ["home","away"].flatMap(side =>
    [["GK",7,31],["DC",23,29],["ML",39,12],["MC",38,31],["FC",48,31]].map(
      ([position,x,y]) => [side+position,{side,position,x:side==="home"?x:100-x,y}]
    )
  )
);
const event = (kind,side,offset_ms,fields={}) => ({
  id:kind+offset_ms, kind, side, offset_ms, minute:1, ...fields,
});

function animate(events,{start=0,end=16000}={}) {
  const session = {frames:[{from:0,events}],frameIndex:0,eventIndex:0};
  const update = movement(), poses = new Map();
  let action = null;
  for (let time=start;time<=end;time+=20) {
    while ((events[session.eventIndex]?.offset_ms ?? Infinity)<=time) {
      const next=events[session.eventIndex++];
      if (!["yellow","red"].includes(next.kind)) action={event:next,at:next.offset_ms};
    }
    const {ball,players}=update({
      time,formation,action,cue:nextCue(session,time),homeShare:.5,active:true,
    });
    poses.set(time,{...ball,players:Object.fromEntries(
      [...players].map(([id,p])=>[id,{x:p.x,y:p.y}]),
    )});
  }
  return poses;
}

for (const side of ["home","away"]) {
  test("match penalty for "+side+" is one kick towards its attacking goal", () => {
    const defending = opposition(side);
    const poses = animate([
      event("foul",defending,6000,{player_id:defending+"ML"}),
      event("yellow",defending,7000),
      event("penalty_awarded",side,9000),
      event("wide",side,13000,{
        restart:"penalty", player_id:side+"FC", other_player_id:defending+"GK",
      }),
    ], {end:15100});
    const progress = x => side==="home" ? x : 100-x;
    const foul=poses.get(5960);
    assert(progress(foul.x)>=85,"attacking buildup brings the ball into the box");
    assertFoulContact(foul,defending+"ML",side);
    const setup=poses.get(12000);
    assert.equal(progress(setup.x),90);
    assert.equal(setup.y,31);
    assert(progress(setup.players[defending+"GK"].x)>97);
    for (const team of ["home","away"]) {
      for (const position of ["DC","ML","MC"]) {
        const x=progress(setup.players[team+position].x);
        assert(x>=73 && x<=81,"outfield players wait outside the penalty area");
      }
    }
    const all=[...poses.values()];
    assert(all.every(p=>progress(p.x)>=0),"the opposite goal is never used");
    assert.equal(all.filter((p,i)=>i>0 && progress(p.x)>100 && progress(all[i-1].x)<=100).length,1);
  });
}

function assertFoulContact(pose,foulerId,attackingSide) {
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const fouler=pose.players[foulerId];
  const opponents=Object.entries(pose.players).filter(([id])=>id.startsWith(attackingSide));
  assert(distance(fouler,pose)<3,"recorded fouler reaches the ball");
  assert(opponents.some(([,p])=>distance(fouler,p)<4 && distance(p,pose)<2),
    "recorded fouler reaches the opponent on the ball");
}

test("an ordinary foul brings the recorded player to the opponent with the ball", () => {
  const poses=animate([event("foul","away",6000,{player_id:"awayML"})],{end:6100});
  assertFoulContact(poses.get(5960),"awayML","home");
});

test("a quick foul after the goal kick still shows contact with the recorded player", () => {
  const poses=animate([
    event("wide","home",10000,{player_id:"homeFC", other_player_id:"awayGK"}),
    event("foul","home",13340,{player_id:"homeML"}),
  ],{end:13400});
  assertFoulContact(poses.get(13300),"homeML","away");
});

test("the free-kick announcement leaves the method of the restart open", () => {
  const award=event("direct_free_kick","away",10000,{player_id:"awayFC",player_name:"Taker"});
  const poses=animate([
    event("foul","home",6000,{player_id:"homeML"}),
    award,
    event("wide","away",14000,{restart:"free_kick",player_id:"awayFC"}),
  ],{end:14100});
  assertFoulContact(poses.get(5960),"homeML","away");
  for (const [locale,label] of [["ru","Штрафной"],["en","Free kick"]]) {
    context.locale=locale;
    assert.equal(liveText({},award),label);
  }
});

test("a replay seek just before the outcome still shows the penalty from the mark", () => {
  const poses=animate([
    event("foul","home",3000),
    event("penalty_awarded","away",4000),
    event("wide","away",12000,{restart:"penalty",player_id:"awayFC",other_player_id:"homeGK"}),
  ], {start:10000,end:13200});
  assert.equal(poses.get(11360).x,10);
  const all=[...poses.values()];
  assert(all.every(p=>p.x<100));
  assert.equal(all.filter((p,i)=>i>0 && p.x<0 && all[i-1].x>=0).length,1);
});

test("the ball crosses the touchline before the throw-in and comes back onto the field", () => {
  const poses=animate([event("throw_in","away",12000)]);
  const before=[...poses].filter(([time])=>time<12000);
  assert(before.some(([,p])=>p.y>=0 && p.y<=62));
  assert(before.some(([,p])=>p.y<0 || p.y>62),"ball goes out before the event");
  const restart=poses.get(12600);
  assert(restart.y===-.35 || restart.y===62.35);
  const resumed=[...poses].filter(([time])=>time>13900);
  assert(resumed.some(([,p])=>p.y>0 && p.y<62),"throw returns ball to play");
  assert.equal(words.ru.events.throw_in,"Аут");
});

test("a shootout kick still uses the same end for either side", () => {
  for (const side of ["home","away"]) {
    const poses=animate([
      event("penalty_missed",side,5000,{player_id:side+"FC"}),
    ], {end:5880});
    assert.equal(poses.get(4300).x,90);
    assert([...poses.values()].some(p=>p.x>100));
    assert([...poses.values()].every(p=>p.x>=0));
  }
});
