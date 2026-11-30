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
          y:side === "home" ? y : pitchHeight-y, side, position});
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
  const styles = getComputedStyle(canvas);
  const color = name => styles.getPropertyValue(name).trim();
  const moss = color("--moss"), turf = color("--turf"), shade = color("--turf-shade");
  const ivory = color("--ivory"), ink = color("--ink"), light = color("--light");
  const scale = canvas.width / 112;
  const transform = (ctx) => ctx.setTransform(scale,0,0,scale,6*scale,5*scale);
  transform(grass);
  grass.fillStyle = moss;
  grass.fillRect(-6,-5,112,72);
  for (let i=0; i<10; i++) {
    grass.fillStyle = i % 2 ? shade : turf;
    grass.fillRect(i*10,0,10,pitchHeight);
  }
  grass.strokeStyle = ivory;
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
    grass.fillStyle = ivory;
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

  return ({players,ball,holder},colors,action) => {
    context.setTransform(1,0,0,1,0,0);
    context.drawImage(surface,0,0);
    transform(context);
    for (const [id,player] of players) {
      const involved=action?.event?.player_id===id || action?.event?.other_player_id===id;
      if (holder===id) dot(player.x,player.y,2.26,ivory,ink,0.23);
      dot(player.x,player.y,involved?1.88:1.49,colors[player.side],
        involved?"#f5ce81":light,involved?0.56:0.47);
    }
    dot(ball.x,ball.y,0.96,light,ink,0.31);
  };
}
