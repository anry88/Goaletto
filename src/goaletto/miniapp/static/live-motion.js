const pitchCenter = {x:50, y:31};
const pitchShots = new Set(["goal","save","post","wide","penalty_scored","penalty_missed"]);
const pitchCues = new Set([...pitchShots,"corner","throw_in","direct_free_kick","penalty_awarded","foul","injury","interception"]);
const shotFlightTime = 620;
const touchBeforeShot = 230;
const isShootoutKick = event => event.kind==="penalty_scored" || event.kind==="penalty_missed";
const pitchOther = side => side === "home" ? "away" : "home";
const pitchDirection = side => side === "home" ? 1 : -1;
const pitchClamp = (n,min,max) => Math.min(max,Math.max(min,n));
const pitchDistance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const pitchMix = (a,b,t) => ({x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t});

function pitchApproach(from,to,step) {
  return pitchMix(from,to,Math.min(1,step/(pitchDistance(from,to)||1)));
}

function pitchLaneDistance(point, start, end) {
  const dx=end.x-start.x, dy=end.y-start.y;
  const t=((point.x-start.x)*dx+(point.y-start.y)*dy)/(dx*dx+dy*dy||1);
  return t>0.15 && t<0.85 ? pitchDistance(point,pitchMix(start,end,t)) : Infinity;
}

const pitchRoles = {
  GK:"keeper", DC:"back", DL:"back", DR:"back", DM:"cover",
  ML:"wide", MR:"wide", AML:"wide", AMR:"wide", AMC:"forward", FC:"forward",
};
const pitchRole = position => pitchRoles[position] ?? "link";

function createLiveMovement() {
  const players = new Map();
  let ball={...pitchCenter}, holder=null, lastHolder=null, flight=null;
  let timeBefore=null, nextPass=0, stintUntil=0, seenAction=null, firedShot=null;
  let restart=null, pendingShot=null, shot=null, moveIndex=0;
  let throwExit=null, foulScene=null;

  const current = () => players.get(holder);
  const sidePlayers = side => [...players.values()].filter(p=>p.side===side);

  function closest(side,point,filter=()=>true) {
    return sidePlayers(side).filter(filter).reduce((best,p) =>
      !best || pitchDistance(p,point)<pitchDistance(best,point) ? p : best,null);
  }

  function contact(player) {
    return {x:player.x+pitchDirection(player.side)*0.9,y:player.y+0.46};
  }

  function send(target,time,duration,point=null) {
    const end = target ? contact(target) : point;
    if (!end) return;
    flight = {
      from:{...ball}, target:target?.id ?? null, end, time, duration,
    };
    lastHolder=holder;
    holder=null;
  }

  function take(player) {
    holder=player?.id ?? null;
    flight=null;
  }

  function beginStint(time,homeShare,side) {
    const share=side==="home"?homeShare:1-homeShare;
    stintUntil=time+18000*pitchClamp(share,0.18,0.82);
  }

  function ballAt(time,dt) {
    if (flight) {
      const target=players.get(flight.target);
      const end=target?contact(target):flight.end;
      const fraction=pitchClamp((time-flight.time)/flight.duration,0,1);
      ball=pitchMix(flight.from,end,fraction*(1.18-0.18*fraction));
      if (fraction===1) take(target);
    } else if (current()) {
      ball=pitchApproach(ball,contact(current()),dt*25);
    }
  }

  function openTeammate(owner,recycle) {
    const dir=pitchDirection(owner.side);
    const rivals=sidePlayers(pitchOther(owner.side));
    let best=null, bestScore=Infinity;
    for (const player of sidePlayers(owner.side)) {
      if (player.id===owner.id) continue;
      const distance=pitchDistance(owner,player);
      const progress=(player.x-owner.x)*dir*(recycle?-1:1);
      const traffic=rivals.some(rival=>pitchLaneDistance(rival,owner,player)<2.2);
      const wingPreference=(moveIndex%4===2 && Math.abs(player.y-owner.y)>15)?-5:0;
      const score=Math.abs(distance-17)+Math.max(0,-progress)*0.7
        -Math.min(progress,22)*0.30+(traffic?12:0)+wingPreference+
        (player.id===lastHolder?8:0)+(player.position==="GK" && !recycle?20:0);
      if (score<bestScore) { best=player; bestScore=score; }
    }
    return best;
  }

  function targetPoint(cue) {
    if (!cue?.event.side || !pitchShots.has(cue.event.kind) || cue.event.restart ||
        isShootoutKick(cue.event)) return null;
    const {event}=cue, dir=pitchDirection(event.side);
    return {x:50+dir*32,y:pitchClamp(ball.y,22,40)};
  }

  function actors(cue,point) {
    if (!point || !cue?.event.side) return {runner:null,keeper:null};
    const {event}=cue, dir=pitchDirection(event.side);
    const runner=players.get(event.player_id) ??
      closest(event.side,point,p=>p.position!=="GK") ?? closest(event.side,point);
    const keeper=players.get(event.other_player_id) ??
      closest(pitchOther(event.side),{x:50+dir*48,y:31},p=>p.position==="GK");
    return {runner,keeper};
  }

  function planFoul(cue) {
    if (foulScene?.id===cue.event.id) return foulScene;
    const fouler=players.get(cue.event.player_id), side=pitchOther(cue.event.side);
    const dir=pitchDirection(side);
    const contactPoint=fouler ? pitchMix(ball,fouler,.45) : ball;
    const point=cue.foulRestart?.restart==="penalty" ? penaltyFoulPoint(side)
      : cue.foulRestart?.restart==="free_kick" ? freeKickPoint(side)
      : {x:50+dir*pitchClamp((contactPoint.x-50)*dir,-41,33),y:pitchClamp(contactPoint.y,6,56)};
    const control=current() ?? players.get(flight?.target);
    const runner=control?.side===side && control.position!=="GK" ? control
      : closest(side,point,p=>p.position!=="GK") ?? closest(side,point);
    foulScene={id:cue.event.id,point,fouler:fouler?.id,runner:runner?.id};
    return foulScene;
  }

  function movementTarget(base,focus,attacking,withBall) {
    const dir=pitchDirection(base.side), role=pitchRole(base.position);
    const progress=(focus.x-50)*dir;
    const lateral=focus.y-base.y;
    let depth=0, width=0;
    if (role==="keeper") {
      depth=pitchClamp(progress*.09,-2,5);
      width=(focus.y-31)*.15;
    } else if (attacking) {
      if (role==="back" || role==="cover") {
        // A back can offer a backward pass while the front line pushes up.
        depth=pitchClamp(4-progress*.23,-5,9)+(base.lane===0?3:0);
        width=lateral*(role==="cover"?0.27:0.08);
      } else if (role==="wide") {
        depth=pitchClamp(progress*.48+9+base.lane*2,0,26);
        const edge=base.y<31 ? 7 : 55;
        width=(edge-base.y)*.65+(focus.y-31)*.13;
      } else {
        depth=pitchClamp(progress*(role==="forward"?.38:.52)+8+base.lane*2,-4,24);
        width=lateral*(role==="forward"?0.31:0.41)+(base.lane-1)*2.5;
      }
      if (withBall) {
        depth+=5;
        width+=pitchClamp((31-base.y)*.16,-4,4);
      }
    } else {
      // The nearest midfielder steps out. The rest of the line protects depth.
      if (role==="back" || role==="cover") {
        depth=pitchClamp(progress*(role==="back"?.43:.29)-2-base.lane*2,-21,9);
        width=lateral*(role==="back"?.29:.42);
      } else if (role==="forward") {
        depth=pitchClamp(-progress*.19-3+base.lane*2,-9,10);
        width=(31-base.y)*.19;
      } else {
        depth=pitchClamp(progress*.24-4-base.lane,-12,10);
        width=lateral*(role==="wide"?.25:.32);
      }
    }
    return {x:pitchClamp(base.x+dir*depth,4,96),y:pitchClamp(base.y+width,4,58)};
  }

  function supportRun(player,time,attacking) {
    const base=player.base;
    const role=pitchRole(base.position);
    if (role==="keeper") return {x:0,y:0};
    const duration=2450+(base.runSlot%5)*370;
    const phase=((time+base.runSlot*431)%duration)/duration;
    const run=Math.sin(Math.PI*phase)**2;
    const longitudinal=role==="wide"||role==="link" ? 4.2 : role==="forward" ? 3.3 : 2.0;
    const depth=attacking || base.lane===0 ? 1 : -1;
    const lane=base.y<31 ? -1 : 1;
    return {x:pitchDirection(base.side)*depth*longitudinal*run,y:lane*(1.8+(base.runSlot%3)*.9)*run};
  }

  function movePlayers(dt,formation,point,runner,keeper,active,time,cue,foul) {
    if (!active) return;
    const reaction=shot && time<shot.reactUntil ? shot : null;
    const attackingSide=runner?.side ?? reaction?.side ?? current()?.side
      ?? players.get(flight?.target)?.side;
    const focus=point ?? ball;
    const pursuer=!foul && attackingSide &&
      closest(pitchOther(attackingSide),ball,p=>p.position!=="GK");
    const shotProgress=reaction ? pitchClamp((time-reaction.launchedAt)/850,0,1) : 0;
    for (const [id,base] of formation) {
      const player=players.get(id);
      const dir=pitchDirection(base.side), role=pitchRole(base.position);
      if (shot?.shootout) {
        if (reaction?.keeper===id) {
          const dive={x:99,y:pitchClamp(reaction.finish.y,26,36)};
          Object.assign(player,pitchApproach(player,dive,dt*12));
        } else if (reaction?.shooter===id) {
          Object.assign(player,pitchApproach(player,{x:92,y:31},dt*5));
        }
        continue;
      }
      const attacking=base.side===attackingSide;
      const movement=movementTarget(player.base,focus,attacking,id===holder);
      if (id!==holder) {
        const run=supportRun(player,time,attacking);
        movement.x=pitchClamp(movement.x+run.x,4,96);
        movement.y=pitchClamp(movement.y+run.y,4,58);
      }
      let target=movement, speed=(role==="keeper"?5.5:role==="back"?7.1:9.0)+player.base.lane*.7;
      if (foul && (id===foul.fouler || id===foul.runner)) {
        const left=Math.max(0,cue.at-time);
        const attackDir=pitchDirection(pitchOther(cue.event.side));
        const spacing=id===foul.fouler ? pitchClamp(left/340,1.6,7) : -pitchClamp(left/520,0,6);
        target={x:pitchClamp(point.x+attackDir*spacing,1,99),y:point.y};
        speed=pitchClamp(pitchDistance(player,target)*1000/Math.max(180,left-220),11,27);
      } else if (reaction?.keeper===id) {
        // Follow the shot's lateral direction through the contact with the net or hands.
        target={x:50-dir*47,y:pitchClamp(reaction.finish.y,25.5,36.5)};
        speed=13;
      } else if (runner?.id===id && reaction?.shooter!==id) {
        const remaining=cue.at-time;
        const lead=pitchClamp((remaining-shotFlightTime)/560,0,10);
        target={x:point.x-dir*lead,y:point.y+(base.y-31)*lead*.025};
        speed=14;
      } else if (keeper?.id===id) {
        target={x:50-dir*46,y:pitchClamp(point.y,26,36)};
        speed=8;
      } else if (attacking && (point || reaction) && ["forward","wide","link"].includes(role)) {
        const inBox=focus.x>75 || focus.x<25;
        const run=cue ? pitchClamp((7600-(cue.at-time)-player.base.lane*420)/2800,0,1) : 1;
        if (inBox) {
          const lane=player.base.lane;
          const centreLine=role==="forward" ? 28+(lane-1)*6 : base.y<31 ? 20 : 43;
          const runOn=shotProgress*(6+lane*2);
          const depth=role==="link"?23:role==="wide"?33:39;
          const cut=base.y<31 ? -1 : 1;
          const y=centreLine+cut*shotProgress*(role==="wide"?4:2+lane);
          const goalRun={x:50+dir*pitchClamp(depth+lane*2+runOn,0,47),y};
          target=pitchMix(movement,goalRun,run);
          speed+=2;
        }
      } else if (pursuer?.id===id) {
        const threat=runner ?? ball;
        target=pitchMix(movement,threat,point||reaction?0.63:0.49);
        speed=10.8;
      } else if (!attacking && reaction && role==="back" && pitchDistance(player,ball)<30) {
        const nearPost=base.y<31 ? 24 : 38;
        target={x:50-dir*(30+player.base.lane*3+7*shotProgress),y:nearPost};
        speed=9;
      } else if (flight?.target===id) {
        target=pitchMix(movement,{x:player.x+2.5*dir,y:player.y},0.52);
      }
      Object.assign(player,pitchApproach(player,target,dt*speed));
    }
  }

  function finishAction(action,time,homeShare,cue) {
    if (!action || action.event.id===seenAction || time-action.at>1800) return;
    seenAction=action.event.id;
    const {event}=action;
    if (!event.side) return;
    if (event.kind==="foul") {
      const next=cue?.event;
      const point=foulScene?.id===event.id ? foulScene.point : ball;
      if (next?.minute===event.minute && next.side===pitchOther(event.side)) {
        if (next.kind==="penalty_awarded" && cue.following) {
          prepareDirectShot(cue.following,time,cue.followingAt-shotFlightTime,{
            hold:penaltyFoulPoint(next.side), placeAt:cue.at,
          });
          return;
        }
        if (next.kind==="direct_free_kick" && cue.following) {
          prepareDirectShot(cue.following,time,cue.followingAt-shotFlightTime,{spot:point});
          return;
        }
      }
      startRestart("freeKick",pitchOther(event.side),{x:pitchClamp(point.x,3,97),
        y:pitchClamp(point.y,3,59)},time,time+2200);
      return;
    }
    if (event.kind==="throw_in") {
      if (throwExit?.event.id!==event.id) prepareThrowExit(event,time,action.at);
      return;
    }
    if (["direct_free_kick","penalty_awarded"].includes(event.kind)) {
      const following=cue?.event;
      const kind=event.kind==="penalty_awarded" ? "penalty" : "free_kick";
      if (following?.side===event.side && following.minute===event.minute && following.restart===kind) {
        prepareDirectShot(following,time,cue.at-shotFlightTime);
      }
      return;
    }
    if (event.kind==="injury") {
      startRestart("drop",current()?.side ?? event.side,ball,time,time+1900);
      return;
    }
    if (event.kind==="interception") {
      const receiver=closest(pitchOther(event.side),ball,p=>p.position!=="GK");
      if (receiver) send(receiver,time,520);
      beginStint(time,homeShare,pitchOther(event.side));
      nextPass=time+1050;
      return;
    }
    if (event.kind==="corner") {
      if (restart?.event?.id!==event.id) {
        prepareCorner(action,time,time+2100,cue?.event);
      }
      return;
    }
    if (isShootoutKick(event)) {
      if (firedShot!==event.id && restart?.event?.id!==event.id) {
        preparePenalty(action,time,time+1700);
      }
      return;
    }
    if (pitchShots.has(event.kind) && firedShot!==event.id) {
      if (restart?.event?.id===event.id) return;
      if (event.restart) {
        prepareDirectShot(event,time,time+850);
        return;
      }
      const {runner,keeper}=actors(action,targetPoint(action));
      restart=null;
      if (runner && holder!==runner.id) {
        if (!flight) send(runner,time,420);
        pendingShot={event,runner:runner.id,keeper:keeper?.id};
      } else {
        shoot(event,time,540,keeper);
      }
    }
  }

  function shoot(event,time,duration,keeper) {
    const shootout=isShootoutKick(event);
    const dir=shootout ? 1 : pitchDirection(event.side);
    firedShot=event.id;
    const goal=event.kind==="goal" || event.kind==="penalty_scored";
    const saved=event.kind==="save" && keeper;
    const finish=saved ? contact(keeper) : {
      x:50+dir*(goal?51.5:52),
      y:goal ? (ball.y<=31?35:27) : event.kind==="wide"?43:event.kind==="post"?26:39,
    };
    shot={side:event.side,shooter:event.player_id,keeper:keeper?.id,finish,kind:event.kind,shootout,
      launchedAt:time,reactUntil:time+duration+(goal?1200:550),
      restartAt:shootout ? null : time+duration+(goal?420:230)};
    send(saved ? keeper : null,time,duration,finish);
  }

  function passTime(receiver) {
    return pitchClamp(pitchDistance(ball,receiver)*25,280,840);
  }

  function buildToTouch(time,touchAt,runner) {
    const left=touchAt-time;
    if (holder!==runner.id && left<=passTime(runner)) {
      // Let an arriving pass complete when there is still time for the last ball.
      if (!flight) {
        send(runner,time,Math.max(240,left));
      }
      return;
    }
    if (flight || time<nextPass || left<950) return;

    const owner=current();
    const runnerPoint=pitchMix(ball,runner,.53);
    const support=closest(runner.side,runnerPoint,p=>
      p.id!==runner.id && p.id!==owner?.id && p.id!==lastHolder && p.position!=="GK"
    ) ?? closest(runner.side,runnerPoint,p=>p.id!==runner.id && p.id!==owner?.id);
    if (!support) return;

    const travel=passTime(support);
    // Leave time for the follow-up pass and a touch in front of the shooter.
    const followUp=pitchClamp(pitchDistance(support,runner)*26,310,850);
    if (travel+followUp+230>left) return;
    send(support,time,travel);
    nextPass=time+travel+360;
  }

  function playBuildup(cue,time,runner,keeper) {
    if (firedShot===cue.event.id) return;
    const release=cue.at-shotFlightTime;
    if (holder===runner.id && time>=release) {
      shoot(cue.event,time,Math.max(290,cue.at-time),keeper);
      return;
    }
    buildToTouch(time,release-touchBeforeShot,runner);
  }

  function restartTargets(kind,side,spot,taker,receiver,keeper) {
    const targets=new Map();
    const dir=pitchDirection(side);
    if (kind==="penalty") {
      const waiting=[...players.values()].filter(p=>p!==taker && p!==keeper);
      waiting.forEach((p,i)=>{
        const angle=2*Math.PI*i/waiting.length, radius=i%2===0?7:4.8;
        targets.set(p.id,{x:50+radius*Math.cos(angle),y:31+radius*Math.sin(angle)});
      });
      if (taker) targets.set(taker.id,{x:spot.x-1.1,y:31});
      if (keeper) targets.set(keeper.id,{x:99,y:31});
      return targets;
    }
    if (kind==="matchPenalty") {
      for (const team of [side,pitchOther(side)]) {
        const waiting=sidePlayers(team).filter(p=>p!==taker && p.position!=="GK")
          .sort((a,b)=>a.base.y-b.base.y);
        const depth=team===side ? 26 : 30;
        waiting.forEach((p,i)=>targets.set(p.id,{
          x:50+dir*(depth-(i%2)*1.5),y:10+42*(i+.5)/waiting.length,
        }));
      }
      if (taker) targets.set(taker.id,{x:spot.x-dir*1.1,y:31});
      if (keeper) targets.set(keeper.id,{x:50+dir*49,y:31});
      return targets;
    }
    if (kind==="kickoff") {
      for (const p of players.values()) {
        const ownDirection=pitchDirection(p.side);
        const x=p.side===side?p.base.x:50-ownDirection*Math.max(9,Math.abs(50-p.base.x));
        targets.set(p.id,{x,y:p.base.y});
      }
      if (taker) targets.set(taker.id,{x:50-dir*1.05,y:31});
      return targets;
    }

    for (const p of players.values()) {
      targets.set(p.id,movementTarget(p.base,spot,p.side===side,false));
    }

    if (kind==="corner") {
      const farSide=spot.y<31?1:-1;
      for (const team of [side,pitchOther(side)]) {
        const attack=team===side;
        const outfield=sidePlayers(team).filter(p=>p!==taker && p.position!=="GK");
        const ordered=outfield.sort((a,b)=>{
          if (a===receiver) return -1;
          if (b===receiver) return 1;
          // Send the advanced players into the box and keep the last line back.
          const direction=pitchDirection(team);
          return (b.base.x-a.base.x)*direction;
        });
        ordered.forEach((p,i)=>{
          const depth=i<5 ? 42+(i%2)*3+(attack?0:2) : i<8 ? 29+(i-5)*4 : attack?10:22;
          const width=i<5 ? (i-2)*4.2*farSide : (p.base.y-31)*.75;
          targets.set(p.id,{x:50+dir*depth,y:31+width+(attack?0:1.7*farSide)});
        });
      }
      if (keeper) targets.set(keeper.id,{x:50+dir*48.5,y:31-farSide*2.5});
    } else if (kind==="freeKick" || kind==="directFreeKick") {
      const towardsGoal={x:50+dir*50,y:31};
      const distance=pitchDistance(spot,towardsGoal);
      const defenders=sidePlayers(pitchOther(side)).filter(p=>p.position!=="GK")
        .sort((a,b)=>pitchDistance(a,spot)-pitchDistance(b,spot));
      const wallSize=distance<34 ? 3 : 1;
      const dx=(towardsGoal.x-spot.x)/distance, dy=(towardsGoal.y-spot.y)/distance;
      defenders.slice(0,wallSize).forEach((p,i)=>{
        const offset=(i-(wallSize-1)/2)*3.2;
        targets.set(p.id,{x:pitchClamp(spot.x+dx*8.8-dy*offset,2,98),
          y:pitchClamp(spot.y+dy*8.8+dx*offset,2,60)});
      });
      if (keeper) targets.set(keeper.id,{x:50+dir*47,y:pitchClamp(spot.y,27,35)});
    } else if (kind==="goalKick" || kind==="keeperHold") {
      for (const p of players.values()) {
        const point=targets.get(p.id);
        if (p.side===side && p.position!=="GK") {
          point.x=pitchClamp(point.x+dir*5,4,96);
          point.y=pitchClamp(31+(p.base.y-31)*1.22,4,58);
        } else if (p.side!==side && (point.x-50)*dir<-33) {
          point.x=50-dir*33;
        }
      }
    }

    if (taker && kind==="throwIn") {
      targets.set(taker.id,{x:spot.x,y:spot.y});
    } else if (taker) {
      targets.set(taker.id,{x:pitchClamp(spot.x-dir*1.1,1,99),
        y:kind==="corner" ? (spot.y<31?2.3:59.7) : spot.y});
    }
    return targets;
  }

  function startRestart(kind,side,spot,time,kickAt,{
    event=null,taker=null,receiver=null,keeper=null,hold=null,placeAt=time,foul=null,
  }={}) {
    const kicker=taker ?? closest(side,spot,p=>p.position!=="GK") ?? closest(side,spot);
    const targets=restartTargets(kind,side,spot,kicker,receiver,keeper);
    const runs=new Map();
    const spread=kickAt-time;
    if (foul) {
      const dir=pitchDirection(side);
      for (const id of [foul.fouler,foul.runner]) {
        const player=players.get(id);
        if (!player || player===kicker) continue;
        const offset=id===foul.fouler ? 5 : -4;
        const toward={x:pitchClamp(foul.point.x+dir*offset,1,99),y:foul.point.y};
        targets.set(id,pitchApproach(player,toward,spread*.016));
      }
    }
    for (const [id,target] of targets) {
      const player=players.get(id);
      const delay=player===kicker ? 0 : (player.base.runSlot%5)*Math.min(85,spread*.045);
      runs.set(id,{from:{x:player.x,y:player.y},target,start:time+delay,
        end:kickAt-Math.min(320,spread*.16)+(player===kicker?90:0)});
    }
    const placement=hold ? {spot,at:placeAt} : null;
    restart={kind,side,event,kickAt,taker:kicker?.id,receiver:receiver?.id,keeper:keeper?.id,runs,placement};
    ball={...(hold ?? spot)};
    flight=holder=shot=pendingShot=null;
  }

  function prepareCorner(cue,time,kickAt,following) {
    const {event}=cue,dir=pitchDirection(event.side);
    const spot={x:50+dir*49.4,y:ball.y<31?.7:61.3};
    const taker=closest(event.side,spot,p=>p.position!=="GK" && p.id!==following?.player_id);
    const nearGoal={x:50+dir*40,y:31};
    const receiver=players.get(following?.player_id) ??
      closest(event.side,nearGoal,p=>p!==taker && p.position!=="GK");
    const keeper=closest(pitchOther(event.side),nearGoal,p=>p.position==="GK");
    startRestart("corner",event.side,spot,time,kickAt,{event,taker,receiver,keeper});
  }

  function preparePenalty(cue,time,kickAt) {
    const {event}=cue;
    const spot={x:90,y:31};
    const taker=players.get(event.player_id) ?? closest(event.side,spot,p=>p.position!=="GK");
    const keeper=closest(pitchOther(event.side),spot,p=>p.position==="GK");
    startRestart("penalty",event.side,spot,time,kickAt,{event,taker,keeper});
  }

  function penaltyFoulPoint(side) {
    return {x:50+pitchDirection(side)*38,y:25};
  }

  function freeKickPoint(side) {
    return {x:50+pitchDirection(side)*26,y:26};
  }

  function prepareDirectShot(event,time,kickAt,{hold=null,placeAt=time,spot=null}={}) {
    if (restart?.event?.id===event.id || firedShot===event.id) return;
    const dir=pitchDirection(event.side), penalty=event.restart==="penalty";
    spot=spot ?? (penalty ? {x:50+dir*40,y:31} : freeKickPoint(event.side));
    const taker=players.get(event.player_id);
    const keeper=players.get(event.other_player_id) ??
      closest(pitchOther(event.side),spot,p=>p.position==="GK");
    startRestart(penalty?"matchPenalty":"directFreeKick",event.side,spot,time,Math.max(time+550,kickAt),
      {event,taker,keeper,hold,placeAt});
  }

  function prepareThrowExit(event,time,at) {
    const x=pitchClamp(ball.x+pitchDirection(pitchOther(event.side))*4,7,93);
    const near=ball.y<31;
    const duration=Math.max(320,at-time-180);
    throwExit={event,at:Math.max(at+140,time+duration+140),spot:{x,y:near?-.35:62.35}};
    restart=pendingShot=shot=null;
    send(null,time,duration,{x,y:near?-2.4:64.4});
  }

  function afterShot(time,cue) {
    if (shot?.restartAt==null || flight || time<shot.restartAt) return;
    const {side,kind,keeper}=shot;
    const defence=pitchOther(side), dir=pitchDirection(side);
    if (kind==="goal") {
      startRestart("kickoff",defence,pitchCenter,time,time+2800);
    } else if (cue?.event.kind==="corner" && cue.event.side===side) {
      prepareCorner(cue,time,Math.max(time+950,cue.at),cue.following);
    } else {
      const catches=kind==="save" && players.has(keeper);
      const spot=catches ? ball : {x:50+dir*45,y:ball.y<31?27:35};
      const duration=catches ? 1600 : 2100;
      // A close foul after a goal kick needs time for the receiver and challenge.
      const nearbyFoul=cue?.event.kind==="foul" && cue.event.side===side && cue.at-time<3600;
      const foul=nearbyFoul ? planFoul(cue) : null;
      const receiver=players.get(foul?.runner);
      const wait=receiver ? pitchClamp(cue.at-time-1550,320,duration) : duration;
      startRestart(catches?"keeperHold":"goalKick",defence,spot,time,time+wait,
        {taker:players.get(keeper),receiver,foul});
    }
  }

  function advanceRestart(time,homeShare) {
    const {kind,side,event,kickAt,runs}=restart;
    if (restart.placement && time>=restart.placement.at) {
      ball={...restart.placement.spot};
      restart.placement=null;
    }
    const taker=players.get(restart.taker);
    for (const [id,{from,target,start,end}] of runs) {
      const p=players.get(id);
      if (!p) continue;
      const t=pitchClamp((time-start)/Math.max(1,end-start),0,1);
      Object.assign(p,pitchMix(from,target,t*t*(3-2*t)));
    }
    if (time<kickAt) return;
    const receiver=players.get(restart.receiver) ??
      (taker && openTeammate(taker,kind==="kickoff" || kind==="freeKick"));
    const keeper=players.get(restart.keeper);
    restart=null;
    if (["penalty","matchPenalty","directFreeKick"].includes(kind)) {
      shoot(event,time,shotFlightTime,keeper);
      return;
    }
    if (receiver) send(receiver,time,kind==="corner" ? 680 : passTime(receiver));
    else take(taker);
    beginStint(time,homeShare,side);
    nextPass=time+1100;
  }

  function update({time,formation,cue,action,homeShare,active,phase}) {
    const reset=timeBefore===null || time<timeBefore-1500 || time-timeBefore>6500;
    const dt=reset ? 1/30 : pitchClamp((time-timeBefore)/1000,0,0.09);
    timeBefore=time;
    if (reset) {
      players.clear();
      ball={...pitchCenter};
      holder=lastHolder=flight=restart=pendingShot=shot=throwExit=foulScene=null;
      moveIndex=0;
      seenAction=firedShot=null;
      nextPass=stintUntil=time;
    }
    for (const id of players.keys()) if (!formation.has(id)) players.delete(id);
    let slot=0;
    for (const [id,base] of formation) {
      const player=players.get(id);
      if (player) {
        player.position=base.position;
        Object.assign(player.base,base);
      } else {
        players.set(id,{...base,id,base:{...base,lane:slot%3,runSlot:slot}});
      }
      slot++;
    }
    const clearPlay=!restart && !shot && !throwExit;
    const foul=clearPlay && cue?.event.kind==="foul" && cue.event.side ? planFoul(cue) : null;
    const point=clearPlay ? foul?.point ?? targetPoint(cue) : null;
    const {runner,keeper}=foul ? {runner:players.get(foul.runner),keeper:null} : actors(cue,point);
    if (!restart) {
      movePlayers(dt,formation,point,runner,keeper,active,time,cue,foul);
    }
    if (!active) {
      if (["half_time","extra_break","extra_half_time"].includes(phase)) {
        flight=holder=restart=pendingShot=shot=throwExit=foulScene=null;
      }
      return {players,ball,holder};
    }
    ballAt(time,dt);

    finishAction(action,time,homeShare,cue);
    afterShot(time,cue);
    if (!restart && !shot && !flight && !pendingShot && !throwExit &&
        cue?.event.kind==="throw_in" && cue.at-time<=1500) {
      prepareThrowExit(cue.event,time,cue.at);
    }
    if (throwExit) {
      if (flight || time<throwExit.at) return {players,ball,holder};
      startRestart("throwIn",throwExit.event.side,throwExit.spot,time,time+1400);
      throwExit=null;
    }
    if (!restart && (!shot || (shot.shootout && !flight)) && cue?.event.side) {
      const remaining=cue.at-time;
      if (isShootoutKick(cue.event) && remaining<=3000 && cue.event.id!==firedShot) {
        preparePenalty(cue,time,Math.max(time+500,cue.at-shotFlightTime));
      } else if (cue.event.restart && remaining<=2000) {
        prepareDirectShot(cue.event,time,cue.at-shotFlightTime);
      } else if (cue.event.kind==="corner" && remaining<=2500) {
        prepareCorner(cue,time,Math.max(time+950,cue.at),cue.following);
      }
    }
    if (restart) {
      advanceRestart(time,homeShare);
      return {players,ball,holder};
    }

    if (pendingShot) {
      const shooter=players.get(pendingShot.runner);
      if (holder===pendingShot.runner || !shooter) {
        shoot(pendingShot.event,time,540,players.get(pendingShot.keeper));
        pendingShot=null;
      } else if (!flight) {
        send(shooter,time,420);
      }
      return {players,ball,holder};
    }

    if (runner && point) {
      if (foul) buildToTouch(time,cue.at-200,runner);
      else playBuildup(cue,time,runner,keeper);
      return {players,ball,holder};
    }
    if (shot || flight || phase==="penalties") return {players,ball,holder};
    if (!current()) {
      const side=cue?.event.side??(homeShare>=0.5?"home":"away");
      const player=closest(side,ball) ?? closest(pitchOther(side),ball);
      if (player) {
        if (pitchDistance(ball,contact(player))>1.2) send(player,time,580);
        else take(player);
        beginStint(time,homeShare,player.side);
        nextPass=time+820;
      }
      return {players,ball,holder};
    }
    if (time>=nextPass) {
      const owner=current();
      const changing=time>=stintUntil;
      const recipient=changing ? closest(pitchOther(owner.side),ball,p=>p.position!=="GK")
        : openTeammate(owner,pitchDirection(owner.side)*(ball.x-50)>21 || moveIndex%7===6);
      if (recipient) {
        const travel=pitchClamp(pitchDistance(ball,recipient)*27,260,900);
        send(recipient,time,travel);
        if (changing) beginStint(time,homeShare,recipient.side);
        moveIndex++;
        nextPass=time+travel+590+(moveIndex%4)*170;
      } else {
        nextPass=time+600;
      }
    }
    return {players,ball,holder};
  }

  return update;
}
