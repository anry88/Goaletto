const pitchCenter = {x:50, y:31};
const pitchShots = new Set(["goal","save","post","wide","penalty_scored","penalty_missed"]);
const pitchCues = new Set([...pitchShots,"corner","foul","injury","interception"]);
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

function createLiveMovement() {
  const players = new Map();
  let ball={...pitchCenter}, holder=null, lastHolder=null, flight=null;
  let timeBefore=null, nextPass=0, stintUntil=0, seenAction=null, firedShot=null, stoppedUntil=0;
  let restartSide=null, pendingShot=null, moveIndex=0;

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

  function movePlayers(dt,formation,point,runner,keeper,active,time) {
    const focus=point??ball;
    const ownerSide=current()?.side??players.get(flight?.target)?.side;
    const pursuer=ownerSide && closest(pitchOther(ownerSide),ball,p=>p.position!=="GK");
    for (const [id,base] of formation) {
      const player=players.get(id);
      const direction=pitchDirection(base.side);
      const onBall=id===holder;
      const goal=base.position==="GK";
      const shift=(focus.x-50)*(goal?0.10:0.57);
      const attack=base.side===ownerSide && !goal ? 7*direction : 0;
      const support=onBall && !point ? direction*3 : 0;
      const movement={
        x:pitchClamp(base.x+shift+attack+support,4,96),
        y:pitchClamp(base.y+(focus.y-31)*(goal?0.20:0.36),4,58),
      };
      let target=movement, speed=goal?5.5:9.2;
      if (runner?.id===id) {
        target=point;
        speed=14;
      } else if (keeper?.id===id) {
        target={x:50-direction*46,y:pitchClamp(point.y,26,36)};
        speed=8;
      } else if (pursuer?.id===id && !flight && !point) {
        target=pitchMix(movement,ball,0.44);
        speed=10;
      } else if (flight?.target===id) {
        target=pitchMix(movement,{x:player.x+2.5*direction,y:player.y},0.52);
      }
      // A short set-piece pause leaves the closest players on the ball.
      if (active && (time>=stoppedUntil || runner?.id===id)) {
        Object.assign(player,pitchApproach(player,target,dt*speed));
      }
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
      stoppedUntil=time+1020;
      return;
    }
    if (event.kind==="interception") {
      const receiver=closest(pitchOther(event.side),ball,p=>p.position!=="GK");
      if (receiver) send(receiver,time,520);
      beginStint(time,homeShare,pitchOther(event.side));
      nextPass=time+1450;
      return;
    }
    if (event.kind==="corner") {
      const nearGoal={x:50+pitchDirection(event.side)*32,y:31};
      const receiver=closest(event.side,nearGoal,p=>p.id!==runner?.id && p.position!=="GK");
      if (receiver) send(receiver,time,770);
      nextPass=time+1420;
      return;
    }
    if (pitchShots.has(event.kind) && firedShot!==event.id) {
      if (runner && holder!==runner.id) {
        if (flight?.target!==runner.id) send(runner,time,420);
        pendingShot={event,runner:runner.id,keeper:keeper?.id};
      } else {
        shoot(event,time,540,keeper);
      }
    }
  }

  function shoot(event,time,duration,keeper) {
    const dir=pitchDirection(event.side);
    firedShot=event.id;
    if (event.kind==="save" && keeper) {
      send(keeper,time,duration);
      nextPass=time+duration+950;
      return;
    }
    const goal=event.kind==="goal" || event.kind==="penalty_scored";
    const finish={x:50+dir*(goal?51.5:52),y:event.kind==="wide"?43:event.kind==="post"?26:31};
    if (event.kind==="penalty_missed") finish.y=39;
    send(null,time,duration,finish);
    restartSide=pitchOther(event.side);
    stoppedUntil=time+duration+(goal?1150:680);
    nextPass=stoppedUntil+680;
  }

  function update({time,formation,cue,action,homeShare,active}) {
    const reset=timeBefore===null || time<timeBefore-1500 || time-timeBefore>6500;
    const dt=reset ? 1/30 : pitchClamp((time-timeBefore)/1000,0,0.09);
    timeBefore=time;
    if (reset) {
      players.clear();
      ball={...pitchCenter};
      holder=lastHolder=flight=restartSide=pendingShot=null;
      moveIndex=0;
      seenAction=firedShot=null;
      nextPass=stoppedUntil=stintUntil=time;
    }
    for (const id of players.keys()) if (!formation.has(id)) players.delete(id);
    for (const [id,base] of formation) {
      if (!players.has(id)) players.set(id,{...base,id});
      else players.get(id).position=base.position;
    }
    const point=targetPoint(cue);
    const {runner,keeper}=actors(cue,point);
    movePlayers(dt,formation,point,runner,keeper,active,time);
    if (!active) return {players,ball,holder};
    ballAt(time,dt);

    const outcomePoint=targetPoint(action);
    const outcomeActors=actors(action,outcomePoint);
    finishAction(action,time,homeShare,outcomeActors.runner,outcomeActors.keeper);
    if (pendingShot) {
      if (holder===pendingShot.runner || !players.has(pendingShot.runner)) {
        shoot(pendingShot.event,time,540,players.get(pendingShot.keeper));
        pendingShot=null;
      }
      return {players,ball,holder};
    }

    if (runner && point && !restartSide && time>=stoppedUntil) {
      const left=cue.at-time;
      if (pitchShots.has(cue.event.kind) && firedShot!==cue.event.id
        && holder===runner.id && left<=720) {
        shoot(cue.event,time,Math.max(300,left),keeper);
      } else if (holder!==runner.id && flight?.target!==runner.id
        && ((!flight && time>=nextPass) || left<1500)) {
        // A supporting player receives the buildup pass before it reaches the shooter.
        const owner=current();
        const supports=owner?.side===runner.side && left>3200 && pitchDistance(owner,runner)>20;
        const relay=supports ? closest(runner.side,pitchMix(ball,runner,0.48),
          p=>p.id!==owner.id && p.id!==runner.id && p.position!=="GK") : null;
        send(relay??runner,time,relay?520:Math.min(710,Math.max(300,left-720)));
        nextPass=time+(relay?980:760);
      }
      return {players,ball,holder};
    }
    if (time<stoppedUntil || flight) return {players,ball,holder};
    if (!current()) {
      const side=restartSide??cue?.event.side??(homeShare>=0.5?"home":"away");
      const player=closest(side,restartSide?pitchCenter:ball) ?? closest(pitchOther(side),ball);
      if (player) {
        if (pitchDistance(ball,contact(player))>1.2) send(player,time,restartSide?850:580);
        else take(player);
        beginStint(time,homeShare,player.side);
        restartSide=null;
        nextPass=time+1100;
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
