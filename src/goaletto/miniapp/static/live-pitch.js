const pitchWidth = 100;
const pitchHeight = 62;
const pitchSlots = {
  GK:[7,31], DL:[23,10], DC:[22,31], DR:[23,52],
  DM:[32,31], ML:[39,12], MC:[38,31], MR:[39,50],
  AML:[46,15], AMC:[44,31], AMR:[46,47], FC:[48,31],
};

function liveTeamColors(teams) {
  const valid = (value) => /^#?[0-9a-f]{6}$/i.test(value ?? "")
    ? "#" + value.replace("#", "") : null;
  const home = valid(teams.home.colors[0]) ?? "#991a45";
  const away = valid(teams.away.colors[0]) ?? "#1b5eca";
  const distance = (a,b) => {
    const channel = (hex,index) => parseInt(hex.slice(index,index+2),16);
    return Math.hypot(...[1,3,5].map((i) => channel(a,i) - channel(b,i)));
  };
  const alternate = valid(teams.away.colors[1]);
  const contrast = distance(home,away) >= 75 ? away
    : alternate && distance(home,alternate) >= 75 ? alternate
    : distance(home,"#ffdf57") > distance(home,"#536dff") ? "#ffdf57" : "#536dff";
  return {home, away:contrast};
}

function livePitchLayout(lineups) {
  const positions = new Map();
  for (const side of ["home","away"]) {
    const groups = new Map();
    for (const player of lineups[side]) {
      if (!groups.has(player.position)) groups.set(player.position, []);
      groups.get(player.position).push(player);
    }
    for (const [position, players] of groups) {
      const [baseX,baseY] = pitchSlots[position] ?? pitchSlots.MC;
      players.forEach((player,index) => {
        const y = baseY + (index - (players.length-1)/2) * 8;
        positions.set(player.id, {x:side === "home" ? baseX : pitchWidth-baseX,
          y:side === "home" ? y : pitchHeight-y, side});
      });
    }
  }
  return positions;
}

function createLivePitch(canvas) {
  const context = canvas.getContext("2d");
  if (!context) return null;
  const surface = document.createElement("canvas");
  surface.width = canvas.width;
  surface.height = canvas.height;
  const grass = surface.getContext("2d");
  if (!grass) return null;
  const scale = canvas.width / 112;
  const transform = (ctx) => ctx.setTransform(scale,0,0,scale,6*scale,5*scale);
  transform(grass);
  grass.fillStyle = "#112b24";
  grass.fillRect(-6,-5,112,72);
  for (let i=0; i<10; i++) {
    grass.fillStyle = i % 2 ? "#1b523d" : "#205e45";
    grass.fillRect(i*10,0,10,pitchHeight);
  }
  grass.strokeStyle = "#b4d1be";
  grass.lineWidth = 0.30;
  grass.strokeRect(0,0,pitchWidth,pitchHeight);
  grass.strokeRect(0,15,15,32);
  grass.strokeRect(pitchWidth-15,15,15,32);
  grass.strokeRect(0,24,5,14);
  grass.strokeRect(pitchWidth-5,24,5,14);
  grass.strokeRect(-3,26,3,10);
  grass.strokeRect(pitchWidth,26,3,10);
  grass.beginPath();
  grass.moveTo(50,0);
  grass.lineTo(50,pitchHeight);
  grass.stroke();
  grass.beginPath();
  grass.arc(50,31,8,0,2*Math.PI);
  grass.stroke();
  for (const x of [10,50,90]) {
    grass.beginPath();
    grass.arc(x,31,0.42,0,2*Math.PI);
    grass.fillStyle = "#b4d1be";
    grass.fill();
  }

  function dot(x,y,r,fill,stroke,width) {
    context.beginPath();
    context.arc(x,y,r,0,2*Math.PI);
    context.fillStyle = fill;
    context.fill();
    context.strokeStyle = stroke;
    context.lineWidth = width;
    context.stroke();
  }

  return (time, positions, colors, action, moving) => {
    context.setTransform(1,0,0,1,0,0);
    context.drawImage(surface,0,0);
    transform(context);
    const seconds = time/1000;
    const drift = moving ? Math.sin(seconds*1.55)*5.4 + Math.sin(seconds*.46)*2.1 : 0;
    let ballX = 50+drift, ballY = 31 + (moving ? Math.sin(seconds*.97)*3.9 : 0);
    const incident = action?.event;
    const elapsed = action ? Math.max(0,time-action.at)/1000 : 0;
    const attack = incident && ["goal","save","post","wide","corner","interception","penalty_scored","penalty_missed"]
      .includes(incident.kind);
    if (moving && attack && elapsed < 4 && incident.side) {
      const direction = incident.side === "home" ? 1 : -1;
      const actor = positions.get(incident.player_id);
      const begin = Math.min(1,elapsed/1.3);
      const end = incident.kind === "goal" || incident.kind==="penalty_scored" ? 51
        : incident.kind === "interception" ? 19 : 43;
      ballX = (actor?.x ?? 50) * (1-begin) + (50+direction*end) * begin;
      const targetY = incident.kind === "corner" ? 2 : incident.kind === "wide" ? 43 : 31;
      ballY = (actor?.y ?? 31) * (1-begin) + targetY * begin;
      const back = Math.max(0, (elapsed-2.6)/1.4);
      ballX = ballX*(1-back)+(50+drift)*back;
      ballY = ballY*(1-back)+31*back;
    }
    let i = 0;
    for (const [id, position] of positions) {
      const wave = moving ? Math.sin(seconds*1.25 + i*.9) : 0;
      const push = moving ? Math.max(-3, Math.min(3,(ballX-50)*.10)) : 0;
      const x = Math.min(98, Math.max(2,position.x + wave*1.2 + push));
      const y = Math.min(59, Math.max(3,position.y + wave*.68));
      const highlighted = incident && elapsed < 3 &&
        [incident.player_id,incident.other_player_id].includes(id);
      dot(x,y,highlighted ? 2.04 : 1.49,colors[position.side],
        highlighted ? "#ffdc71" : "#f3f3dd",highlighted ? .55 : .47);
      i++;
    }
    dot(ballX,ballY,1.0,"#fff","#15251f",.31);
  };
}
