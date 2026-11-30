const pitchCenter = {x:50, y:31};
const pitchShots = new Set(["goal","save","post","wide","penalty_scored","penalty_missed"]);
const pitchCues = new Set([...pitchShots,"corner","foul","injury","interception"]);
const shotFlightTime = 620;
const touchBeforeShot = 230;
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
  let timeBefore=null, nextPass=0, stintUntil=0, seenAction=null, firedShot=null, stoppedUntil=0;
  let restartSide=null, kickoff=null, pendingShot=null, shot=null, deadUntil=0, moveIndex=0;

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
    if (!cue?.event.side) return null;
    const {event}=cue, dir=pitchDirection(event.side);
    if (event.kind==="corner") return {x:50+dir*49,y:ball.y<31?1:61};
    if (pitchShots.has(event.kind)) {
      const penalty=event.kind.startsWith("penalty_");
      return {x:50+dir*(penalty?39:32),y:penalty?31:pitchClamp(ball.y,22,40)};
    }
    return null;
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

  function movePlayers(dt,formation,point,runner,keeper,active,time,cue) {
    if (!active) return;
    const setPiece=time<deadUntil;
    const reaction=shot && time<shot.reactUntil ? shot : null;
    const attackingSide=runner?.side ?? reaction?.side ?? current()?.side
      ?? players.get(flight?.target)?.side;
    const focus=point ?? ball;
    const pursuer=!setPiece && attackingSide && closest(pitchOther(attackingSide),ball,p=>p.position!=="GK");
    const shotProgress=reaction ? pitchClamp((time-reaction.launchedAt)/850,0,1) : 0;
    for (const [id,base] of formation) {
      const player=players.get(id);
      const dir=pitchDirection(base.side), role=pitchRole(base.position);
      const attacking=base.side===attackingSide;
      const movement=movementTarget(player.base,focus,attacking,id===holder);
      if (id!==holder) {
        const run=supportRun(player,time,attacking);
        movement.x=pitchClamp(movement.x+run.x,4,96);
        movement.y=pitchClamp(movement.y+run.y,4,58);
      }
      let target=movement, speed=(role==="keeper"?5.5:role==="back"?7.1:9.0)+player.base.lane*.7;
      if (reaction?.keeper===id) {
        // Follow the shot's lateral direction through the contact with the net or hands.
        target={x:50-dir*47,y:pitchClamp(reaction.finish.y,25.5,36.5)};
        speed=13;
      } else if (runner?.id===id && reaction?.shooter!==id) {
        const remaining=cue.at-time;
        const lead=pitchShots.has(cue.event.kind) ? pitchClamp((remaining-shotFlightTime)/560,0,10) : 0;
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
      Object.assign(player,pitchApproach(player,target,dt*speed*(setPiece ? .52 : 1)));
    }
  }

  function finishAction(action,time,homeShare,runner,keeper) {
    if (!action || action.event.id===seenAction || time-action.at>1800) return;
    seenAction=action.event.id;
    const {event}=action;
    if (!event.side) return;
    if (event.kind==="foul" || event.kind==="injury") {
      flight=null;
      holder=null;
      restartSide=event.kind==="foul"?pitchOther(event.side):event.side;
      stoppedUntil=deadUntil=time+(event.kind==="foul"?650:900);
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
      const nearGoal={x:50+pitchDirection(event.side)*32,y:31};
      const receiver=closest(event.side,nearGoal,p=>p.id!==runner?.id && p.position!=="GK");
      if (receiver) send(receiver,time,770);
      nextPass=time+1080;
      return;
    }
    if (pitchShots.has(event.kind) && firedShot!==event.id) {
      if (runner && holder!==runner.id) {
        if (!flight) send(runner,time,420);
        pendingShot={event,runner:runner.id,keeper:keeper?.id};
      } else {
        shoot(event,time,540,keeper);
      }
    }
  }

  function shoot(event,time,duration,keeper) {
    const dir=pitchDirection(event.side);
    firedShot=event.id;
    const goal=event.kind==="goal" || event.kind==="penalty_scored";
    const saved=event.kind==="save" && keeper;
    const finish=saved ? contact(keeper) : {
      x:50+dir*(goal?51.5:52),
      y:goal ? (ball.y<=31?35:27) : event.kind==="wide"?43:event.kind==="post"?26:39,
    };
    shot={side:event.side,shooter:event.player_id,keeper:keeper?.id,finish,
      launchedAt:time,reactUntil:time+duration+(goal?1550:800)};
    if (saved) {
      send(keeper,time,duration);
      nextPass=time+duration+520;
      return;
    }
    send(null,time,duration,finish);
    if (event.kind==="goal") {
      kickoff={side:pitchOther(event.side),taker:null,kickAt:null};
    } else if (!event.kind.startsWith("penalty_")) {
      restartSide=pitchOther(event.side);
    }
    stoppedUntil=time+duration+(goal?720:450);
    nextPass=stoppedUntil+430;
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
    const isShot=pitchShots.has(cue.event.kind);
    if (isShot) {
      const release=cue.at-shotFlightTime;
      if (holder===runner.id && time>=release) {
        shoot(cue.event,time,Math.max(290,cue.at-time),keeper);
        return;
      }
      buildToTouch(time,release-touchBeforeShot,runner);
    } else {
      buildToTouch(time,cue.at-300,runner);
    }
  }

  function centreKickoff(time,homeShare,dt) {
    if (kickoff.kickAt===null) {
      for (const player of players.values()) {
        player.x=player.base.x;
        player.y=player.base.y;
      }
      ball={...pitchCenter};
      shot=null;
      flight=null;
      holder=null;
      restartSide=null;
      const taker=closest(kickoff.side,pitchCenter,p=>p.position!=="GK");
      if (taker) {
        taker.x=50-pitchDirection(kickoff.side)*1.05;
        taker.y=31;
      }
      kickoff.taker=taker?.id;
      kickoff.kickAt=time+340;
    }
    const taker=players.get(kickoff.taker);
    for (const player of players.values()) {
      if (player===taker) continue;
      const {base}=player;
      const run=supportRun(player,time,player.side===kickoff.side);
      const left=player.side==="home";
      const target={x:pitchClamp(base.x+run.x, left?4:51, left?49:96),
        y:pitchClamp(base.y+run.y,4,58)};
      Object.assign(player,pitchApproach(player,target,dt*4));
    }
    if (time>=kickoff.kickAt) {
      if (taker) {
        const receiver=openTeammate(taker,true);
        if (receiver) send(receiver,time,passTime(receiver));
        else take(taker);
        beginStint(time,homeShare,kickoff.side);
        nextPass=time+850;
      }
      kickoff=null;
    }
    return {players,ball,holder:kickoff?.taker ?? holder};
  }

  function update({time,formation,cue,action,homeShare,active,phase}) {
    const reset=timeBefore===null || time<timeBefore-1500 || time-timeBefore>6500;
    const dt=reset ? 1/30 : pitchClamp((time-timeBefore)/1000,0,0.09);
    timeBefore=time;
    if (reset) {
      players.clear();
      ball={...pitchCenter};
      holder=lastHolder=flight=restartSide=kickoff=pendingShot=shot=null;
      moveIndex=0;
      seenAction=firedShot=null;
      nextPass=stoppedUntil=stintUntil=deadUntil=time;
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
    const point=kickoff?null:targetPoint(cue);
    const {runner,keeper}=actors(cue,point);
    if (!(kickoff && time>=stoppedUntil)) {
      movePlayers(dt,formation,point,runner,keeper,active,time,cue);
    }
    if (!active) return {players,ball,holder};
    ballAt(time,dt);

    const outcomePoint=targetPoint(action);
    const outcomeActors=actors(action,outcomePoint);
    finishAction(action,time,homeShare,outcomeActors.runner,outcomeActors.keeper);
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

    if (kickoff && time>=stoppedUntil) return centreKickoff(time,homeShare,dt);

    if (runner && point && !restartSide && time>=stoppedUntil) {
      playBuildup(cue,time,runner,keeper);
      return {players,ball,holder};
    }
    if (time<stoppedUntil || flight || phase==="penalties") return {players,ball,holder};
    if (!current()) {
      const side=restartSide??cue?.event.side??(homeShare>=0.5?"home":"away");
      const player=closest(side,restartSide?pitchCenter:ball) ?? closest(pitchOther(side),ball);
      if (player) {
        if (pitchDistance(ball,contact(player))>1.2) send(player,time,restartSide?850:580);
        else take(player);
        beginStint(time,homeShare,player.side);
        restartSide=null;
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
